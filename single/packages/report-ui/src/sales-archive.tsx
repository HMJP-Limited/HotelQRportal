import { ReasonField } from './reason-field.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Archive, RefreshCw, Printer, ShieldCheck, X, Undo2 } from 'lucide-react';
import './sales-archive.css';

type Props = {
  property: string;
  view: string;
  admin?: boolean;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
};
type Named = { id: string; name: string };
type Hotel = {
  name: string;
  zone: string;
  owner: boolean;
  start: string | null;
  days: number;
  adminRead: boolean;
  version: number;
  batches: {
    id: string;
    label: string;
    created: string;
    reason: string;
    actor: string;
    count: number;
    total: number;
    remaining: number;
    review: string;
  }[];
  history: {
    at: string;
    actor: string;
    action: string;
    reason: string;
    ref: string;
    details: {
      label?: string;
      orders?: { number: string; batch: string }[];
      days?: number;
      start?: string;
      adminRead?: boolean;
    };
  }[];
  outlets: Named[];
  staff: Named[];
};
type Row = {
  id: string;
  stamp: string;
  number: string;
  record: string;
  outlet: string;
  destination: string;
  placed: string;
  entered?: string;
  staff?: string;
  status: string;
  stage: string;
  method: string;
  batch: string | null;
  gross: number;
  paid: number;
  discount: number;
  tax: number;
  service: number;
  due: number;
  split: boolean;
  backdated: boolean;
  breakfast: boolean;
  checking: boolean;
  blocked: boolean;
  test: boolean;
  items: { name: string; qty: number; value: number; status: string }[] | null;
  payments: { method: string; status: string; amount: number; refund: number }[] | null;
};
const labels: Record<string, string> = {
  archive: 'Sales archive',
  retire: 'Archive sales',
  restore: 'Restore transactions',
  batches: 'Archive batches',
  history: 'Archive history',
  settings: 'Archive settings',
};
const states: Record<string, string> = {
  paid: 'Paid',
  due: 'Not paid',
  executive: 'Executive',
  inactive: 'Inactive',
};
const money = (n: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(n / 100);
const flags = (r: Row) =>
  [
    r.checking && 'Open check',
    r.blocked && 'In progress',
    r.breakfast && 'Breakfast',
    r.backdated && 'Late entry',
    r.split && 'Split',
    r.test && 'LIVE TEST',
  ]
    .filter(Boolean)
    .join(' · ');
const total = (rows: Row[]) => money(rows.reduce((s, r) => s + r.gross, 0));
export function SalesArchive({ property, view, admin, request }: Props) {
  const root =
    '/api/v1/' + (admin ? 'admin' : 'staff') + '/properties/' + property + '/sales-archive';
  const info = useQuery({
    queryKey: [root],
    queryFn: () => request<Hotel>(root),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <main className="sa">
      {info.data ? (
        <Workspace
          {...{ root, view, admin, request }}
          hotel={info.data}
          refresh={() => void info.refetch()}
        />
      ) : (
        <p role="status">{info.error?.message ?? 'Checking archive access…'}</p>
      )}
    </main>
  );
}
function Workspace({
  root,
  view,
  admin,
  request,
  hotel: h,
  refresh,
}: Omit<Props, 'property'> & { root: string; hotel: Hotel; refresh: () => void }) {
  const retire = view === 'retire',
    restore = view === 'restore',
    change = retire || restore;
  const state = retire ? 'active' : 'archive';
  const date = (s: string) =>
    new Date(s).toLocaleString('en-GB', {
      timeZone: h.zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const batch = new URLSearchParams(location.search).get('batch');
  const [filters, filter] = useState<Record<string, string>>(() => {
    if (restore && batch) return { batch } as Record<string, string>;
    const initial: Record<string, string> = {};
    const params = new URLSearchParams(location.search);
    if (retire && params.get('origin') === 'test') {
      initial.origin = 'test';
      for (const key of ['from', 'until', 'tester', 'outlet', 'status', 'search']) {
        const value = params.get(key);
        if (value) initial[key] = value;
      }
    } else if (retire && h.start) initial.until = h.start;
    return initial;
  });
  const [selected, pick] = useState<string[]>([]),
    [review, show] = useState<Row[]>(),
    [detail, open] = useState<Row>();
  const [message, say] = useState(''),
    [error, warn] = useState(''),
    [busy, wait] = useState(false);
  const [start, setStart] = useState(h.start ?? ''),
    [days, setDays] = useState(h.days),
    [adminRead, allow] = useState(h.adminRead);
  const url = root + '/orders?' + new URLSearchParams({ state, ...filters });
  const query = useQuery({
    queryKey: [url],
    queryFn: () => request<Row[]>(url),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: view === 'archive' || restore || (retire && !!filters.until),
  });
  const rows = query.data ?? [],
    eligible = rows.filter((r) => !retire || (!r.blocked && !r.checking)),
    chosen = eligible.filter((r) => selected.includes(r.id));
  const exceptions =
    retire &&
    review?.some((r) => r.split || r.backdated || r.status === 'due' || r.status === 'executive');
  const update = (name: string, value: string) => {
    const next = { ...filters };
    if (name === 'origin') delete next.tester;
    if (value) next[name] = value;
    else delete next[name];
    filter(next);
    pick([]);
    warn('');
    say('');
  };
  const reload = () => {
    refresh();
    pick([]);
    if (query.data) void query.refetch();
  };
  const attr = (name: string) => ({
    value: filters[name] ?? '',
    onChange: (e: { target: { value: string } }) => update(name, e.target.value),
  });
  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const reason = data.get('reason');
    const body = review
      ? {
          mode: retire ? 'retire' : 'restore',
          reason,
          label: data.get('label'),
          criteria: { state, ...filters },
          reviewed: data.has('reviewed'),
          exceptions: data.has('exceptions'),
          rows: review.map(({ id, stamp }) => ({ id, stamp })),
        }
      : { reason, days, start: start || null, adminRead, version: h.version };
    wait(true);
    warn('');
    say('');
    try {
      const result = await request<{ count?: number; id?: string }>(root, {
        method: review ? 'POST' : 'PUT',
        body: JSON.stringify(body),
      });
      say(
        review
          ? `${result.count} orders ${retire ? 'archived' : 'restored'} · ${result.id}`
          : 'Archive settings saved.',
      );
      form.reset();
      show(undefined);
      reload();
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Unable to save. Refresh and try again.');
    } finally {
      wait(false);
    }
  }
  const reason = (
    <label>
      Reason
      <ReasonField
        category="review"
        name="reason"
        minLength={8}
        maxLength={300}
        required
        placeholder="Explain why this change is needed"
      />
    </label>
  );
  const alert = error && <p role="alert">{error}</p>;
  const stats = (list: Row[]) => (
    <div className="sa-stats">
      {Object.entries({ all: 'Gross value', ...states }).map(([key, name]) => {
        const group = key === 'all' ? list : list.filter((r) => r.status === key);
        return (
          <div key={key}>
            <small>
              {name} · {group.length}
            </small>
            <strong>{total(group)}</strong>
          </div>
        );
      })}
    </div>
  );
  if (view !== 'archive' && (!admin || !h.owner))
    return <p>Only the Super Admin can manage retirement.</p>;
  return (
    <>
      <header>
        <div>
          <small>
            {h.name} · {h.zone}
          </small>
          <h1>{labels[view]}</h1>
        </div>
        <button onClick={reload}>
          <RefreshCw />
          Refresh
        </button>
      </header>
      {message && <p role="status">{message}</p>}
      {!review && alert}
      {view === 'settings' ? (
        <form
          className="sa-panel"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <h2>Retention and access</h2>
          <p>
            The cutoff pre-fills a preview only. No automatic archiving or deletion takes place.
            Review dates are reminders for administrators.
          </p>
          <label>
            Start of live operations ({h.zone})
            <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Review batches after (days)
            <input
              type="number"
              min={1}
              max={36500}
              required
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </label>
          <label className="sa-check">
            <input type="checkbox" checked={adminRead} onChange={(e) => allow(e.target.checked)} />
            Allow hotel-wide property administrators to view and print archived orders
          </label>
          <p>
            Only the super admin can archive or restore sales. Every change requires step-up
            verification.
          </p>
          {reason}
          <button className="sa-primary" disabled={busy}>
            <ShieldCheck />
            Save settings
          </button>
        </form>
      ) : view === 'batches' ? (
        <section className="sa-panel">
          {!h.batches.length && 'No batches yet.'}
          {h.batches.map((b) => (
            <article key={b.id}>
              <h2>
                {b.label} · {totalLabel(b.count, b.total)}
              </h2>
              <small>{b.id}</small>
              <p>
                {date(b.created)} · {b.actor} · {b.reason}
              </p>
              <p>
                {b.remaining} archived · {b.count - b.remaining} restored · Review {date(b.review)}
              </p>
              {!!b.remaining && (
                <a href={'/data/restore?property=' + root.split('/')[5] + '&batch=' + b.id}>
                  Review for restoration
                </a>
              )}
            </article>
          ))}
        </section>
      ) : view === 'history' ? (
        <section className="sa-panel">
          {!h.history.length && 'No changes yet.'}
          {h.history.map((a, i) => (
            <article key={i}>
              <small>
                {date(a.at)} · {a.actor}
              </small>
              <h2>
                {a.action.slice(6).toUpperCase()} · {a.details.label ?? 'Retention and access'}
              </h2>
              <p>{a.reason}</p>
              <small>{a.ref}</small>
              {a.details.orders ? (
                <details>
                  <summary>{a.details.orders.length} orders</summary>
                  {a.details.orders.map((o) => (
                    <div key={o.number}>
                      {o.number} · {o.batch}
                    </div>
                  ))}
                </details>
              ) : (
                <p>
                  Cutoff {a.details.start ?? 'unset'} · {a.details.days} days · Admin read{' '}
                  {a.details.adminRead ? 'on' : 'off'}
                </p>
              )}
            </article>
          ))}
        </section>
      ) : (
        <>
          <section className="sa-panel">
            <div className="sa-filters">
              <label>
                From
                <input type="datetime-local" {...attr('from')} />
              </label>
              <label>
                Before {retire ? '(required)' : ''}
                <input type="datetime-local" {...attr('until')} />
              </label>
              {!retire && (
                <label>
                  Batch
                  <select {...attr('batch')}>
                    <option value="">All batches</option>
                    {h.batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label} · {date(b.created)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Outlet
                <select {...attr('outlet')}>
                  <option value="">All outlets</option>
                  {h.outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              {h.owner && (
                <label>
                  Order origin
                  <select {...attr('origin')}>
                    <option value="">All orders</option>
                    <option value="test">LIVE TEST only</option>
                    <option value="regular">Regular only</option>
                  </select>
                </label>
              )}
              {filters.tester && (
                <button onClick={() => update('tester', '')}>Clear selected test operator ×</button>
              )}
              <label>
                Staff
                <select {...attr('staff')}>
                  <option value="">All staff</option>
                  {h.staff.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select {...attr('status')}>
                  <option value="">All statuses</option>
                  {Object.entries(states).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Search
                <input placeholder="Order, record, room or staff" {...attr('search')} />
              </label>
            </div>
            <div className="sa-row">
              {retire && (
                <button onClick={() => update('until', h.start || '2026-12-23T08:00')}>
                  Preview before {h.start?.replace('T', ' ') || '23 Dec 2026, 08:00'}
                </button>
              )}
              <button
                onClick={() => {
                  filter({});
                  pick([]);
                }}
              >
                Clear filters
              </button>
              <span>Order time · End excluded · {h.zone}</span>
            </div>
          </section>
          {query.isFetching ? (
            <p>Loading sales…</p>
          ) : query.isError ? (
            <p role="alert">{query.error.message}</p>
          ) : rows.length > 1000 ? (
            <p role="alert">
              More than 1,000 matches. Narrow the date range or filters for an accurate review.
            </p>
          ) : !rows.length ? (
            <p className="sa-panel">
              {retire && !filters.until
                ? 'Set the end time to preview active sales.'
                : 'No matching transactions.'}
            </p>
          ) : (
            <>
              {stats(rows)}
              <section className="sa-panel">
                {change && (
                  <>
                    <div className="sa-row">
                      <button onClick={() => pick(eligible.map((r) => r.id))}>
                        Select all eligible
                      </button>
                      <button onClick={() => pick([])}>Clear selection</button>
                      <button
                        className="sa-primary"
                        disabled={!chosen.length}
                        onClick={() => {
                          warn('');
                          show(chosen);
                        }}
                      >
                        {restore ? <Undo2 /> : <Archive />}Review selected ({chosen.length})
                      </button>
                    </div>
                    {retire && (
                      <p>
                        {rows.length - eligible.length} blocked by open checks or ongoing work.
                        Review unpaid balances, split orders and late entries before archiving.
                      </p>
                    )}
                  </>
                )}
                <div className="sa-scroll">
                  <table>
                    <thead>
                      <tr>
                        {change && <th>Select</th>}
                        <th>Order / record</th>
                        <th>Placed</th>
                        <th>Outlet / staff</th>
                        <th>Status</th>
                        <th>Gross</th>
                        <th>Due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id}>
                          {change && (
                            <td>
                              <input
                                aria-label={'Select ' + r.number}
                                type="checkbox"
                                disabled={!eligible.includes(r)}
                                checked={selected.includes(r.id)}
                                onChange={(e) =>
                                  pick(
                                    e.target.checked
                                      ? [...selected, r.id]
                                      : selected.filter((id) => id !== r.id),
                                  )
                                }
                              />
                            </td>
                          )}
                          <td>
                            <button onClick={() => open(r)}>{r.number}</button>
                            <small>{r.record}</small>
                          </td>
                          <td>
                            {date(r.placed)}
                            <small>{r.destination}</small>
                          </td>
                          <td>
                            {r.outlet}
                            <small>{r.staff ?? 'Guest'}</small>
                          </td>
                          <td>
                            <b>{states[r.status]}</b>
                            <small>{flags(r)}</small>
                          </td>
                          <td>{money(r.gross)}</td>
                          <td>{money(r.due)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {review && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            if (busy) e.preventDefault();
            else show(undefined);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(e.currentTarget);
            }}
          >
            <h2>
              {retire ? 'Archive' : 'Restore'} {review.length} orders · {total(review)}
            </h2>
            <p>
              {retire
                ? 'A snapshot will be saved. Selected orders will leave operational reports and queues. Payments, tax records and stock movements are retained.'
                : 'Return orders to operational views without creating new charges, stock movements or print jobs.'}
            </p>
            <div className="sa-review">
              {review.map((r) => (
                <label key={r.id} className="sa-check">
                  <input
                    aria-label={'Keep ' + r.number}
                    type="checkbox"
                    checked
                    onChange={() => {
                      const left = review.filter((s) => s.id !== r.id);
                      pick(left.map((s) => s.id));
                      show(left.length ? left : undefined);
                    }}
                  />
                  <span>{r.number}</span> · {date(r.placed)} · {r.outlet} · {states[r.status]} ·{' '}
                  {money(r.gross)} {flags(r)}
                </label>
              ))}
            </div>
            <label>
              Batch label
              <input name="label" required minLength={3} maxLength={100} />
            </label>
            {reason}
            {exceptions && (
              <label className="sa-check">
                <input name="exceptions" type="checkbox" required />I reviewed flagged orders and
                outstanding balances.
              </label>
            )}
            <label className="sa-check">
              <input type="checkbox" name="reviewed" required />I verified these orders and the
              total.
            </label>
            {alert}
            <div className="sa-row">
              <button disabled={busy} type="button" onClick={() => show(undefined)}>
                Cancel
              </button>
              <button className="sa-primary" disabled={busy}>
                <ShieldCheck />
                Confirm {retire ? 'archive' : 'restore'}
              </button>
            </div>
          </form>
        </dialog>
      )}
      {detail && (
        <dialog
          className="sa-copy"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => open(undefined)}
        >
          <header>
            <h2>Sales record · {detail.batch ? 'Archived copy' : 'Preview'}</h2>
            <button onClick={() => open(undefined)} aria-label="Close">
              <X />
            </button>
          </header>
          <p>
            {h.name} · {date(detail.placed)} · {h.zone}
          </p>
          <h2>{detail.number}</h2>
          <small>
            Record ID {detail.record} · {detail.outlet} · {detail.destination}
          </small>
          <p>
            {detail.staff ?? 'Guest'} · {detail.stage} · {states[detail.status]} · {detail.method}
          </p>
          {detail.entered && (
            <p>
              Entered {date(detail.entered)} · {flags(detail)}
            </p>
          )}
          {detail.items?.map((item, i) => (
            <div className="sa-row" key={i}>
              {item.qty} × <span>{item.name}</span> · {item.status} <b>{money(item.value)}</b>
            </div>
          ))}
          <p>
            Tax {money(detail.tax)} · Service {money(detail.service)} · Adjustments{' '}
            {money(detail.discount)}
          </p>
          <h2>Gross {money(detail.gross)}</h2>
          {detail.payments?.map((pay, i) => (
            <p key={i}>
              {pay.method} · {pay.status} · {money(pay.amount)}{' '}
              {pay.refund ? 'Refund ' + money(pay.refund) : ''}
            </p>
          ))}
          <p>
            Collected {money(detail.paid)} · Due {money(detail.due)}
          </p>
          <small>{detail.batch}</small>
          <button onClick={() => window.print()}>
            <Printer />
            Print copy
          </button>
        </dialog>
      )}
    </>
  );
}
function totalLabel(count: number, value: number) {
  return count + ' orders · ' + money(value);
}
