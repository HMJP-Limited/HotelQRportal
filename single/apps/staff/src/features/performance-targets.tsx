import { ReasonField } from '@hotelqr/report-ui';
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Target, RefreshCw, Plus, Check, Pencil, Bell } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import './oversight.css';
import './performance-targets.css';

const metrics = {
  sales: 'Sales',
  net: 'Net collected',
  orders: 'Regular orders',
  units: 'Regular units',
  due: 'Outstanding balance',
  executive: 'Executive consumption',
};
const cycles = { day: 'Daily', week: 'Weekly', month: 'Monthly' };
const states = {
  behind: 'Behind pace',
  ahead: 'Ahead of pace',
  over: 'Above limit',
  on_track: 'On track',
  within: 'Within tolerance',
  early: 'Grace period',
};
type Metric = keyof typeof metrics;
type Cycle = keyof typeof cycles;
type Key = { outlet: string; metric: Metric; cadence: Cycle };
type Result = {
  goal: number;
  actual: number;
  expected: number;
  variance: number;
  cycle: string;
  until: string;
  checked: string;
  status: keyof typeof states;
  progress: number;
  tolerance: number;
  grace: number;
};
type Plan = Key & {
  id: string;
  goal: number;
  revision: number;
  enabled: boolean;
  tolerance: number;
  grace: number;
  changed: string;
  author: string;
  result: Result | null;
};
type Entry = Key & { details: Result };
type Alert = Entry & {
  id: string;
  opened: string;
  cleared: string | null;
  resolution: string | null;
  reviewer: string | null;
  acknowledged: string | null;
  note: string | null;
};
type Data = {
  currency: string;
  zone: string;
  editable: string[];
  outlets: { name: string; id: string }[];
  targets: Plan[];
  events: Alert[];
  closed: Entry[];
};
const cap = (m: Metric) => m === 'due' || m === 'executive';
const count = (m: Metric) => m === 'units' || m === 'orders';
const dict = (values: Record<string, string>) =>
  Object.entries(values).map(([k, v]) => (
    <option value={k} key={k}>
      {v}
    </option>
  ));

export function PerformanceTargets({ property }: { property: string }) {
  const user = currentUser()!.id,
    path = '/api/v1/staff/oversight/' + property + '/targets';
  const q = useQuery({
    queryKey: [user, path],
    queryFn: ({ signal }) => api<Data>(path, { signal }),
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  const client = useQueryClient();
  async function refresh() {
    await Promise.all([
      q.refetch(),
      client.invalidateQueries({ queryKey: [user, path + '/count'] }),
    ]);
  }
  return (
    <main className="ov perf">
      <div className="ov-row">
        <h1>
          <Target /> Performance targets
        </h1>
        <button disabled={q.isFetching} onClick={() => void refresh()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {q.isError ? (
        <p role="alert">Cannot load targets. Check your connection and God View access.</p>
      ) : q.data ? (
        <Board key={user} data={q.data} path={path} refresh={refresh} />
      ) : (
        <p>Loading outlet targets…</p>
      )}
    </main>
  );
}

function Board({
  data: d,
  path,
  refresh,
}: {
  data: Data;
  path: string;
  refresh: () => Promise<void>;
}) {
  const [outlet, setOutlet] = useState(''),
    [cycle, setCycle] = useState(''),
    [tab, show] = useState('Targets');
  const [editor, edit] = useState<Plan | 'new' | null>(null),
    [ack, review] = useState(''),
    [busy, pending] = useState(false),
    [message, notify] = useState('');
  const visible = (k: Key) => (!outlet || outlet === k.outlet) && (!cycle || cycle === k.cadence);
  const name = (k: Key) => d.outlets.find((o) => o.id === k.outlet)?.name;
  const title = (k: Key) => (
    <div>
      <small>
        {name(k)} · {cycles[k.cadence]}
      </small>
      <h3>
        {metrics[k.metric]}
        {cap(k.metric) ? ' limit' : ''}
      </h3>
    </div>
  );
  const date = (at: string) =>
    new Date(at).toLocaleString('en-GB', {
      timeZone: d.zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: d.currency });
  const fmt = (m: Metric, n: number) => (count(m) ? n.toLocaleString() : money.format(n / 100));
  const plans = d.targets.filter(visible),
    events = d.events.filter(visible),
    closed = d.closed.filter(visible);
  const waiting = events.filter((e) => !e.cleared && !e.acknowledged).length;
  async function submit(body: object, acknowledge = false) {
    if (busy) return;
    pending(true);
    notify('');
    try {
      await api(path + (acknowledge ? '/acknowledge' : ''), {
        method: acknowledge ? 'POST' : 'PUT',
        body: JSON.stringify(body),
      });
      edit(null);
      review('');
      await refresh();
      notify(acknowledge ? 'Alert acknowledged.' : 'Target saved.');
    } catch {
      notify('Unable to save. Refresh and check for another change or a permissions update.');
    } finally {
      pending(false);
    }
  }
  function summary(k: Key, r: Result) {
    const f = (n: number) => fmt(k.metric, n);
    return (
      <>
        <div className="pt-stat">
          <b data-status={r.status}>{states[r.status]}</b>
          <span>From {r.cycle}</span>
        </div>
        <div className="pt-values">
          <span>
            Actual<strong>{f(r.actual)}</strong>
          </span>
          <span>
            {cap(k.metric) ? 'Limit' : 'Goal'}
            <strong>{f(r.goal)}</strong>
          </span>
        </div>
        <div className="pt-meter" aria-hidden>
          <i
            data-status={r.status}
            style={{ width: Math.max(0, Math.min(100, (r.actual * 100) / r.goal)) + '%' }}
          />
          <em style={{ left: Math.min(100, (r.expected * 100) / r.goal) + '%' }} />
        </div>
        <div className="pt-stat">
          <span>{cap(k.metric) ? 'From limit' : 'From pace of ' + f(r.expected)}</span>
          <b>
            {r.variance > 0 ? '+' : ''}
            {f(r.variance)} · {+((r.variance / r.expected) * 100).toFixed(1)}%
          </b>
        </div>
        <small>
          Tolerance {r.tolerance}% ·{' '}
          {cap(k.metric) ? 'Full limit' : Math.round(100 * r.progress) + '% of period elapsed'} ·
          Ends {date(r.until)}
        </small>
      </>
    );
  }
  return (
    <>
      <p>
        {d.zone} · Checked every five minutes. Weekly targets start Monday. Sales and volume follow
        elapsed time. Balance and executive limits apply in full to orders placed this period.
      </p>
      <div className="ov-row ov-controls">
        <label>
          Outlet
          <select value={outlet} onChange={(e) => setOutlet(e.target.value)}>
            <option value="">All assigned outlets</option>
            {d.outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Period
          <select value={cycle} onChange={(e) => setCycle(e.target.value)}>
            <option value="">All periods</option>
            {dict(cycles)}
          </select>
        </label>
        {d.editable.length ? (
          <button
            className="pt-primary"
            disabled={!!editor || busy}
            onClick={() => {
              edit('new');
              notify('');
              show('Targets');
            }}
          >
            <Plus />
            Add target
          </button>
        ) : (
          <p>Read only</p>
        )}
      </div>
      <div className="ov-row">
        {['Targets', 'Variance alerts', 'Closed periods'].map((s, i) => (
          <button
            key={s}
            disabled={busy || !!editor}
            aria-pressed={s === tab}
            onClick={() => {
              show(s);
              review('');
              notify('');
            }}
          >
            {i === 1 && <Bell />}
            {s} · {[plans.filter((p) => p.enabled).length, waiting + ' new', closed.length][i]}
          </button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      {editor && (
        <Editor
          data={d}
          plan={editor === 'new' ? null : editor}
          outlet={outlet}
          cadence={cycle as Cycle}
          close={() => edit(null)}
          busy={busy}
          save={submit}
        />
      )}
      {tab === 'Targets' && (
        <>
          {!plans.length && !editor && (
            <section className="ov-box">
              <h2>No targets in this view</h2>
              <p>
                Managers can set a recurring goal or limit for each outlet. Alerts start once a
                target is active.
              </p>
            </section>
          )}
          <div className="pt-grid">
            {plans.map((p) => (
              <section key={p.id} className="ov-box">
                <div className="pt-stat">
                  {title(p)}
                  {d.editable.includes(p.outlet) && (
                    <button
                      disabled={!!editor || busy}
                      onClick={() => {
                        notify('');
                        edit(p);
                        document.querySelector('.perf')?.scrollTo(0, 0);
                      }}
                    >
                      <Pencil />
                      Edit
                    </button>
                  )}
                </div>
                {p.result ? (
                  <>
                    {summary(p, p.result)}
                    <small>
                      {Date.now() - Date.parse(p.result.checked) > 600000 ? 'Check overdue · ' : ''}
                      Checked {date(p.result.checked)}
                    </small>
                  </>
                ) : (
                  <p>
                    {p.enabled ? 'Awaiting check' : 'Paused'} · {fmt(p.metric, p.goal)}
                  </p>
                )}
                <small>
                  Updated by {p.author} · {date(p.changed)}
                </small>
              </section>
            ))}
          </div>
        </>
      )}
      {tab === 'Variance alerts' && (
        <>
          <p>
            {events.length
              ? 'Open alerts appear first. Acknowledgement leaves the variance visible until it clears. Showing up to 300 recent alerts.'
              : 'No variance alerts in this view.'}
          </p>
          <div className="pt-grid">
            {events.map((e) => (
              <section key={e.id} className="ov-box">
                {title(e)}
                {summary(e, e.details)}
                <p>
                  Opened {date(e.opened)} ·{' '}
                  {e.cleared ? e.resolution + ' ' + date(e.cleared) : 'Open'}
                </p>
                {e.acknowledged ? (
                  <p>
                    Reviewed by {e.reviewer} · {date(e.acknowledged)}
                    <br />
                    {e.note}
                  </p>
                ) : (
                  !e.cleared &&
                  d.editable.includes(e.outlet) &&
                  (ack === e.id ? (
                    <form
                      onSubmit={(ev) => {
                        ev.preventDefault();
                        void submit(
                          { id: e.id, note: new FormData(ev.currentTarget).get('note') },
                          true,
                        );
                      }}
                    >
                      <label>
                        Review note
                        <input required name="note" minLength={3} maxLength={300} />
                      </label>
                      <div className="ov-row">
                        <button disabled={busy}>
                          <Check />
                          Confirm review
                        </button>
                        <button type="button" disabled={busy} onClick={() => review('')}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button disabled={busy} onClick={() => review(e.id)}>
                      Acknowledge
                    </button>
                  ))
                )}
              </section>
            ))}
          </div>
        </>
      )}
      {tab === 'Closed periods' && (
        <>
          <p>
            {closed.length
              ? 'Final results for up to 200 recent periods.'
              : 'Completed periods will appear here after the next check.'}
          </p>
          <div className="pt-grid">
            {closed.map((e) => (
              <section
                key={[e.outlet, e.cadence, e.metric, e.details.cycle].join('/')}
                className="ov-box"
              >
                {title(e)}
                {summary(e, e.details)}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Editor({
  data,
  plan,
  outlet,
  cadence,
  close,
  busy,
  save,
}: {
  data: Data;
  plan: Plan | null;
  outlet: string;
  cadence: Cycle;
  close: () => void;
  busy: boolean;
  save: (b: object) => Promise<void>;
}) {
  const [site, setSite] = useState(
      plan?.outlet ?? (data.editable.includes(outlet) ? outlet : data.editable[0]!),
    ),
    [period, setPeriod] = useState<Cycle>(plan?.cadence ?? (cadence || 'day')),
    [metric, setMetric] = useState<Metric>(plan?.metric ?? 'sales');
  const duplicate =
    !plan &&
    data.targets.some((t) => t.outlet === site && t.metric === metric && t.cadence === period);
  function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = new FormData(ev.currentTarget);
    void save({
      outlet: site,
      cadence: period,
      metric,
      goal: Math.round(Number(form.get('amount')) * (count(metric) ? 1 : 100)),
      tolerance: Number(form.get('threshold')),
      grace: Number(form.get('grace')),
      enabled: form.has('enabled'),
      reason: form.get('reason'),
      revision: plan?.revision ?? 0,
    });
  }
  return (
    <form className="ov-box" onSubmit={submit}>
      <h2>{plan ? 'Edit target' : 'New target'}</h2>
      <div className="ov-row">
        <label>
          Service outlet
          <select disabled={!!plan} value={site} onChange={(e) => setSite(e.target.value)}>
            {data.outlets
              .filter((o) => data.editable.includes(o.id))
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Repeat
          <select
            disabled={!!plan}
            value={period}
            onChange={(e) => setPeriod(e.target.value as Cycle)}
          >
            {dict(cycles)}
          </select>
        </label>
        <label>
          Metric
          <select
            disabled={!!plan}
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {dict(metrics)}
          </select>
        </label>
      </div>
      <div key={metric} className="ov-row">
        <label>
          {cap(metric) ? 'Limit' : 'Goal'} {count(metric) ? 'quantity' : data.currency}
          <input
            required
            type="number"
            name="amount"
            min={count(metric) ? 1 : 0.01}
            step={count(metric) ? 1 : 0.01}
            max={count(metric) ? 1e12 : 1e10}
            defaultValue={plan ? plan.goal / (count(metric) ? 1 : 100) : ''}
          />
        </label>
        <label>
          Alert threshold (%)
          <input
            required
            type="number"
            min={0}
            max={100}
            name="threshold"
            defaultValue={plan?.tolerance ?? (cap(metric) ? 0 : 10)}
          />
        </label>
        {!cap(metric) && (
          <label>
            Wait until period elapsed (%)
            <input
              type="number"
              required
              min={0}
              max={95}
              name="grace"
              defaultValue={plan?.grace ?? 25}
            />
          </label>
        )}
      </div>
      <p>
        {cap(metric)
          ? 'Alert when the limit is exceeded by at least the threshold. Zero flags any excess.'
          : 'Alerts compare actual results with expected pace in both directions after the waiting period.'}{' '}
        Changes apply immediately to the whole current period.
      </p>
      <div className="ov-row">
        <label>
          Reason for change
          <ReasonField category="review" required name="reason" minLength={3} maxLength={300} />
        </label>
        <label className="pt-check">
          <input type="checkbox" defaultChecked={plan?.enabled ?? true} name="enabled" />
          Active
        </label>
        <button type="button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className="pt-primary" disabled={busy || duplicate}>
          Save target
        </button>
      </div>
      {duplicate && (
        <p role="alert">This target already exists. Edit the existing target instead.</p>
      )}
    </form>
  );
}
