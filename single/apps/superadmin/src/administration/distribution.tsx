import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ShieldCheck,
  ArrowRight,
  Activity,
  ChartColumn,
  Landmark,
  Users,
  Boxes,
  Link2,
  MapPin,
  SlidersHorizontal,
  History,
  Workflow,
  CalendarDays,
  CircleCheck,
  ChevronRight,
  ReceiptText,
  Plus,
  Pause,
  ArrowUp,
  ArrowDown,
  Trash2,
} from 'lucide-react';
import { DistributionReport, type DistributionRow } from '@hotelqr/report-ui';
import type { Policy, Profile, Plan, Sample } from '../../../api/src/payment/distribution.js';
import { ownerApi } from '../api.js';
import './collections.css';
import { Empty, Metric, PanelTitle, WorkspaceHeader, type Navigate } from './paystack-workspace.js';
import './distribution.css';
type Version = {
  config: Policy;
  version: number;
  author: string;
  reviewer: string;
  status: string;
  created: string;
};
type Bank = {
  code: string;
  details: { name: string; last: string; bank: string; verified: boolean };
};
type Snapshot = {
  user: string;
  owner: boolean;
  operator: boolean;
  approver: boolean;
  timeZone: string;
  v?: Version;
  versions: Version[];
  report: DistributionRow[];
  users: { id: string; name: string }[];
  outlets: { id: string; nameI18n: { en: string } }[];
  banks: Bank[];
  accounts: { id: string; bank: string; last: string; status: string; code?: string }[];
  history: {
    id: string;
    actor: string;
    subject: string;
    action: string;
    note: string;
    created: string;
  }[];
  rows: {
    plan: Plan;
    ref: string;
    amount: number;
    fee: number;
    issue: string;
    version: number;
    created: string;
    paid: string;
    number: string;
    reference: string;
    channel: string;
    recovered: number;
    lines:
      | {
          recipient: string;
          state: string;
          amount: number;
          maker: string;
          evidence: string;
          transfer_ref: string;
        }[]
      | null;
  }[];
};
type Rule = Profile['rules'][number];
const blank: Policy = {
  enabled: false,
  members: [],
  profiles: [],
  pools: [],
  mappings: [],
  approvers: [],
  operators: [],
};
const sample = {
  amount: 5000000,
  channel: 'pool',
  surface: 'guest',
  method: 'transfer',
  type: 'pickup',
  customer: 'unknown',
  category: [],
  item: [],
  tax: 0,
  service: 0,
  tip: 0,
  delivery: 0,
  fee: 0,
  discount: 0,
  outlet: '',
} as Sample;
const titles: Record<string, string> = {
  overview: 'Overview',
  banks: 'Subaccounts',
  beneficiaries: 'Beneficiaries',
  profiles: 'Split profiles',
  rules: 'Distribution rules',
  fees: 'Transaction fees',
  outlets: 'Outlet mapping',
  pool: 'Account pool routing',
  simulator: 'Split simulator',
  transactions: 'Transactions',
  settlements: 'Settlements',
  exceptions: 'Exceptions',
  approvals: 'Approvals',
  settings: 'Settings & audit',
};
const money = (n: number) =>
  '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter((k) => k !== v) : [...a, v]);
const choices = (a: string[]) =>
  a.map((v) => (
    <option key={v} value={v}>
      {v}
    </option>
  ));
const uid = () => crypto.randomUUID();
function Num({ name, n, set }: { name: string; n: number; set: (n: number) => void }) {
  return (
    <label>
      {name}
      <input
        type="number"
        min={0}
        step="0.01"
        value={n / 100 || ''}
        placeholder="0"
        onChange={(e) => set(Math.round(Number(e.target.value) * 100))}
      />
    </label>
  );
}
function Dates({
  item,
  set,
}: {
  item: { from?: string; until?: string };
  set: (x: Partial<{ from: string; until: string }>) => void;
}) {
  return (
    <>
      {(['from', 'until'] as const).map((k) => (
        <label key={k}>
          {k} · UTC
          <input
            type="datetime-local"
            value={item[k]?.slice(0, 16) ?? ''}
            onChange={(e) =>
              set({
                [k]: e.target.value ? new Date(e.target.value + 'Z').toISOString() : undefined,
              })
            }
          />
        </label>
      ))}
    </>
  );
}
function Limit({
  item,
  set,
}: {
  item: { cap: number; period: Rule['period'] };
  set: (v: Partial<{ cap: number; period: Rule['period'] }>) => void;
}) {
  return (
    <>
      <Num name="Period cap (₦) · 0 unlimited" n={item.cap} set={(cap) => set({ cap })} />
      <label>
        Cap resets each
        <select
          value={item.period}
          onChange={(e) => set({ period: e.target.value as Rule['period'] })}
        >
          {choices(['day', 'week', 'month'])}
        </select>
      </label>
    </>
  );
}
function Editor({
  rule: r,
  set,
  targets,
}: {
  rule: Rule;
  set: (v: Partial<Rule>) => void;
  targets: React.ReactNode;
}) {
  return (
    <>
      <div className="collection-fields">
        <label>
          Rule name
          <input value={r.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          Pay to
          <select value={r.to} onChange={(e) => set({ to: e.target.value })}>
            {targets}
          </select>
        </label>
        <label>
          Calculation
          <select
            value={r.kind}
            onChange={(e) => set({ kind: e.target.value as Rule['kind'], value: 0, tiers: [] })}
          >
            {choices([
              'fixed',
              'percentage',
              'remaining',
              'excess',
              'tiers',
              'graduated',
              'remainder',
            ])}
          </select>
        </label>
        {!['tiers', 'graduated', 'remainder'].includes(r.kind) && (
          <Num
            name={r.kind === 'fixed' ? 'Amount (₦)' : 'Rate (%)'}
            n={r.value}
            set={(value) => set({ value })}
          />
        )}
        <Num name="Payment above (₦)" n={r.above} set={(above) => set({ above })} />
        <Num name="Up to (₦) · 0 unlimited" n={r.through} set={(through) => set({ through })} />
        <Num name="Minimum (₦)" n={r.min} set={(min) => set({ min })} />
        <Num name="Maximum (₦) · 0 unlimited" n={r.max} set={(max) => set({ max })} />
        <Limit item={r} set={set} />
        <Dates item={r} set={set} />
      </div>
      {['tiers', 'graduated'].includes(r.kind) && (
        <>
          <p>
            Enter increasing boundaries. Tiers use the highest applicable fixed amount. Graduated
            rates apply only to each band.
          </p>
          {r.tiers.map((t, i) => (
            <nav key={i}>
              <Num
                name="Above (₦)"
                n={t.above}
                set={(above) => set({ tiers: r.tiers.map((x) => (x === t ? { ...t, above } : x)) })}
              />
              <Num
                name={r.kind === 'tiers' ? 'Amount (₦)' : 'Rate (%)'}
                n={t.value}
                set={(value) => set({ tiers: r.tiers.map((x) => (x === t ? { ...t, value } : x)) })}
              />
              <button onClick={() => set({ tiers: r.tiers.filter((x) => x !== t) })}>Remove</button>
            </nav>
          ))}
          <button onClick={() => set({ tiers: [...r.tiers, { above: 0, value: 0 }] })}>
            Add band
          </button>
        </>
      )}
      <nav>
        <label>
          <input
            type="checkbox"
            checked={r.enabled}
            onChange={() => set({ enabled: !r.enabled })}
          />{' '}
          Enabled
        </label>
        <label>
          <input type="checkbox" checked={r.stop} onChange={() => set({ stop: !r.stop })} /> Stop
          after match
        </label>
        <label>
          Match
          <select value={r.match} onChange={(e) => set({ match: e.target.value as Rule['match'] })}>
            {choices(['all', 'any'])}
          </select>
        </label>
        <button
          onClick={() =>
            set({ conditions: [...r.conditions, { field: 'channel', values: ['pool'] }] })
          }
        >
          Add condition
        </button>
      </nav>
      {r.conditions.map((t, i) => {
        const hints = {
          surface: 'guest, staff, desktop, mobile',
          channel: 'hosted, ussd, terminal, pool, instant, manual',
          weekday: 'Mon, Tue, Wed, Thu, Fri, Sat, Sun',
          discount: 'yes, no',
          customer: 'new, returning, unknown',
          hour: '0 to 23 · property time',
          method: 'manual_pos, cash_on_delivery, card, manual_transfer',
          type: 'room, table, pickup',
          category: 'Category IDs',
          item: 'Menu item IDs',
          outlet: 'Outlet IDs',
        };
        return (
          <nav key={i}>
            <select
              aria-label="Condition"
              value={t.field}
              onChange={(e) =>
                set({
                  conditions: r.conditions.map((x) =>
                    x === t ? { field: e.target.value as typeof t.field, values: [] } : x,
                  ),
                })
              }
            >
              {choices(Object.keys(hints))}
            </select>
            <label>
              {hints[t.field]}
              <input
                value={t.values.join(',')}
                onChange={(e) =>
                  set({
                    conditions: r.conditions.map((x) =>
                      x === t ? { ...t, values: e.target.value.split(',') } : x,
                    ),
                  })
                }
              />
            </label>
            <button onClick={() => set({ conditions: r.conditions.filter((x) => x !== t) })}>
              Remove
            </button>
          </nav>
        );
      })}
    </>
  );
}
const descriptions: Record<string, string> = {
  overview: 'Track how payments are shared across outlets and beneficiaries.',
  banks: 'Register verified bank destinations for Paystack payouts.',
  beneficiaries: 'Manage who receives an allocation, their limits and eligible outlets.',
  profiles: 'Define how payments are divided and how the balance is handled.',
  rules: 'Set the order, recipients and thresholds for each allocation.',
  outlets: 'Connect each selling outlet to its settlement profile.',
  fees: 'Choose how processing costs are shared for each profile.',
  pool: 'Connect dedicated accounts or use central settlement.',
  simulator: 'Preview a split or replay historical orders without moving funds.',
  transactions: 'Inspect captured payments, allocations and transfer progress.',
  settlements: 'Compare beneficiary statements with Paystack settlements.',
  exceptions: 'Investigate variances, failed transfers and pending payouts.',
  approvals: 'Check proposed changes and inspect earlier versions.',
  settings: 'Control distribution access and trace configuration changes.',
};
export function Distribution({
  property,
  page,
  navigate,
}: {
  property: string;
  page: string;
  navigate: Navigate;
}) {
  const path = '/api/v1/admin/properties/' + property + '/distribution';
  const [draft, edit] = useState<Policy>(),
    [selected, pick] = useState(''),
    [notice, tell] = useState(''),
    [failed, setFailed] = useState(false),
    [busy, wait] = useState(false),
    [note, write] = useState(''),
    [input, setInput] = useState(sample),
    [result, show] = useState<
      Plan | { count: number; failed: number; unmapped: number; results: Record<string, number> }
    >(),
    [from, start] = useState(''),
    [to, end] = useState(''),
    [index, turn] = useState(0),
    [query, find] = useState(''),
    [create, mode] = useState(false);
  function test(next: Sample) {
    setInput(next);
    show(undefined);
  }
  const dates = {
    from: from ? new Date(from).toISOString() : new Date(Date.now() - 30 * 86400000).toISOString(),
    to: to ? new Date(+new Date(to) + 86400000).toISOString() : new Date().toISOString(),
  };
  const q = useQuery({
    queryKey: ['distribution', property, from, to, index],
    queryFn: () =>
      ownerApi<Snapshot>(path + '?' + new URLSearchParams({ ...dates, page: String(index) })),
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (!draft) return;
    const alert = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', alert);
    return () => window.removeEventListener('beforeunload', alert);
  }, [draft]);
  const [base, version] = useState<number>();
  const d = q.data;
  if (!d)
    return (
      <div role="status">{q.isError ? q.error.message : 'Loading distribution settings…'}</div>
    );
  const latest = d.versions[0],
    pending = latest?.status === 'pending' ? latest : undefined;
  const c = draft ?? d.v?.config ?? blank;
  function patch(x: Partial<Policy>) {
    if (!draft) version(latest?.version ?? 0);
    edit({ ...c, ...x });
    show(undefined);
  }
  const profile = c.profiles.find((t) => t.id === selected) ?? c.profiles[0];
  const update = (x: Partial<Profile>) =>
    patch({ profiles: c.profiles.map((p) => (p === profile ? { ...p, ...x } : p)) });
  const targets = (
    <>
      <option value="hotel">Hotel · main</option>
      {c.members.map((t) => (
        <option value={t.id} key={t.id}>
          {t.name} · {t.bank ? 'Bank' : 'Internal'}
        </option>
      ))}
    </>
  );
  const site = d.outlets.map((o) => (
    <option value={o.id} key={o.id}>
      {o.nameI18n.en}
    </option>
  ));
  const user = (id: string) => d.users.find((u) => u.id === id)?.name ?? id;
  const time = (s: string) => new Date(s).toLocaleString('en-GB', { timeZone: d.timeZone });
  const run = async (body: Record<string, unknown>) => {
    if (busy) return;
    if (
      ['pause', 'schedule', 'release', 'approve', 'resolve', 'bank', 'poolCode'].includes(
        String(body.type),
      ) &&
      !confirm(
        'Confirm ' +
          body.type +
          ' for ' +
          String(body.ref ?? body.version ?? body.code ?? body.name ?? 'this property') +
          '?' +
          (body.type === 'schedule'
            ? ' This authorises a real Paystack transfer at the scheduled time.'
            : body.type === 'release'
              ? ' This will initiate a real Paystack transfer.'
              : ''),
      )
    )
      return;
    wait(true);
    tell('');
    setFailed(false);
    try {
      const value = await ownerApi<Plan & { split_code?: string; code?: string }>(
        path + (body.type === 'preview' ? '/preview' : ''),
        { method: 'POST', body: JSON.stringify({ note, ...body }) },
      );
      if (body.type === 'preview') {
        show(value);
        return;
      }
      if (['propose', 'approve', 'pause', 'reject'].includes(String(body.type))) {
        edit(undefined);
        version(undefined);
      }
      write('');
      tell(
        value.split_code
          ? 'Paystack split created · ' + value.split_code
          : value.code
            ? 'Registered ' + value.code
            : 'Saved. Review the updated status.',
      );
      await q.refetch();
    } catch (e) {
      setFailed(true);
      tell(e instanceof Error ? e.message : 'Request failed. Reconcile before retrying.');
    } finally {
      wait(false);
    }
  };
  const profilePicker = (
    <nav className="ps-profile">
      {profile && (
        <label>
          Working profile
          <select value={profile?.id ?? ''} onChange={(e) => pick(e.target.value)}>
            {c.profiles.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        className="apply"
        onClick={() => {
          const id = uid();
          pick(id);
          patch({
            profiles: [
              ...c.profiles,
              {
                id,
                name: 'Profile ' + (c.profiles.length + 1),
                route: 'hybrid',
                pool: 'central',
                fee: 'hotel',
                exclude: ['tax', 'tip'],
                beforeDiscount: false,
                remainder: 'hotel',
                rules: [],
              },
            ],
          });
        }}
      >
        <Plus size={16} />
        New profile
      </button>
    </nav>
  );
  const reason = (
    <label>
      Reason or evidence · required for changes
      <input
        value={note}
        placeholder="At least five characters"
        onChange={(e) => write(e.target.value)}
      />
    </label>
  );
  const period = (
    <nav className="ps-period" aria-label="Reporting period">
      <CalendarDays size={18} />
      <label>
        From · UTC
        <input
          type="date"
          value={from}
          onChange={(e) => {
            start(e.target.value);
            show(undefined);
            turn(0);
          }}
        />
      </label>
      <label>
        Through · UTC
        <input
          type="date"
          value={to}
          onChange={(e) => {
            end(e.target.value);
            show(undefined);
            turn(0);
          }}
        />
      </label>
      <div>
        <strong>{from || to ? 'Custom period' : 'Last 30 days'}</strong>
        <small>Reports in {d.timeZone}</small>
      </div>
      {(from || to) && (
        <button
          onClick={() => {
            start('');
            end('');
            show(undefined);
            turn(0);
          }}
        >
          Reset dates
        </button>
      )}
    </nav>
  );
  const visibleRows = d.rows
    .slice(0, 100)
    .filter(
      (r) =>
        (page === 'transactions' ||
          r.issue ||
          r.lines?.some((l) => ['variance', 'failed', 'processing'].includes(l.state))) &&
        [r.ref, r.number, r.reference, r.plan.name]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
  const setup = [
    [
      'Beneficiaries',
      'distribution/beneficiaries',
      c.members.length,
      'Choose a bank or internal reserve',
    ],
    ['Split profiles', 'distribution/profiles', c.profiles.length, 'Define a distribution method'],
    [
      'Distribution rules',
      'distribution/rules',
      c.profiles.reduce((n, p) => n + p.rules.length, 0),
      'Set percentages and thresholds',
    ],
    ['Outlet mapping', 'distribution/outlets', c.mappings.length, 'Assign profiles to outlets'],
  ] as const;
  const simulate = (
    <button className="apply" onClick={() => navigate('distribution/simulator')}>
      <Activity size={16} />
      Open simulator
    </button>
  );
  return (
    <div className="collections-page ps-config">
      <WorkspaceHeader
        area="Paystack split configuration"
        title={titles[page]!}
        enabled={!!d.v?.config.enabled}
        status={(d.v?.config.enabled ? 'Active' : 'Off') + (d.v ? ' · V' + d.v.version : '')}
        fetching={q.isFetching}
        description={descriptions[page]!}
        refresh={() => void q.refetch()}
      >
        {page === 'overview' ? (
          simulate
        ) : (
          <button onClick={() => navigate('distribution/overview')}>
            Overview <ArrowRight size={15} />
          </button>
        )}
        {d.v?.config.enabled && d.operator && (
          <button
            className="ps-danger"
            onClick={() => {
              const note = prompt('Why pause new distributions?');
              if (note) void run({ type: 'pause', note });
            }}
          >
            <Pause size={16} />
            Emergency pause
          </button>
        )}
      </WorkspaceHeader>
      {notice && <div role={failed ? 'alert' : 'status'}>{notice}</div>}
      {pending && (
        <div className="ps-callout" role="status">
          <ShieldCheck size={18} />
          <span>
            Version {pending.version} awaits independent review. Active rules remain unchanged.
          </span>
          {page !== 'approvals' && (
            <button onClick={() => navigate('distribution/approvals')}>
              View proposal <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
      {draft && (
        <div className="ps-draft">
          <b>Unpublished draft · {c.enabled ? 'Enable distribution' : 'Distribution off'}</b>
          {reason}
          <button
            className="apply"
            disabled={!d.operator || busy || !!pending || note.trim().length < 5}
            onClick={() => run({ type: 'propose', config: c, version: base })}
          >
            Submit for approval
          </button>
          <button
            onClick={() => {
              edit(undefined);
              show(undefined);
              version(undefined);
            }}
          >
            Discard
          </button>
        </div>
      )}
      {['settlements', 'simulator', 'transactions', 'exceptions'].includes(page) && period}
      {page === 'overview' && (
        <>
          <div className="collection-stats">
            <Metric
              name="Subaccounts"
              icon={Landmark}
              value={d.banks.length}
              hint={d.banks.filter((b) => b.details.verified).length + ' verified'}
              open={() => navigate('distribution/banks')}
            />
            <Metric
              name="Beneficiaries"
              icon={Users}
              value={c.members.length}
              hint={c.members.filter((m) => m.status === 'active').length + ' active'}
              open={() => navigate('distribution/beneficiaries')}
            />
            <Metric
              name="Split profiles"
              icon={Boxes}
              value={c.profiles.length}
              hint={c.mappings.length + ' outlet mappings'}
              open={() => navigate('distribution/profiles')}
            />
            <Metric
              name="Pool links"
              icon={Link2}
              value={c.pools.length}
              hint="Dedicated account routing"
              open={() => navigate('distribution/pool')}
            />
          </div>
          <div className="ps-overview" data-report={!!d.report.length}>
            <section>
              <header>
                <PanelTitle icon={ChartColumn}>Distributions</PanelTitle>
                <button onClick={() => navigate('distribution/transactions')}>
                  Transactions <ArrowRight size={15} />
                </button>
              </header>
              {period}
              {d.report.length ? (
                <DistributionReport rows={d.report} download />
              ) : (
                <Empty icon={ChartColumn} title="No distributions in this period">
                  Only captured payments with a split profile appear here.
                </Empty>
              )}
            </section>
            <section className="ps-setup">
              <PanelTitle icon={Workflow}>
                {draft ? 'Draft configuration' : 'Split configuration'}
              </PanelTitle>
              <p>Check each step before submitting a version for approval.</p>
              {setup.map(([title, next, n, hint], i) => (
                <button key={next} onClick={() => navigate(next)}>
                  {n ? <CircleCheck size={21} /> : <span>{i + 1}</span>}
                  <span>
                    {title}
                    <small>{n ? n + ' configured' : hint}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
              <button onClick={() => navigate('distribution/settings')}>
                <SlidersHorizontal size={18} />
                Settings & audit <ArrowRight size={15} />
              </button>
            </section>
          </div>
        </>
      )}
      {page === 'banks' && (
        <>
          <section>
            <PanelTitle icon={Landmark}>Settlement destinations</PanelTitle>
            <p>
              Bank details are verified with Paystack. To replace a destination, register a new one
              and submit the beneficiary change for approval. Reimport after Paystack verification.
            </p>
            {!d.banks.length && (
              <Empty icon={Landmark} title="No settlement destinations">
                Import a Paystack code or create a subaccount below.
              </Empty>
            )}
            {d.banks.map(({ code, details: t }) => (
              <article key={code}>
                <b>{t.name}</b> · {t.bank} •••• {t.last} · {code} ·{' '}
                {t.verified ? 'Verified' : 'Verification pending'}
              </article>
            ))}
          </section>
          <section>
            <nav>
              <button aria-pressed={!create} onClick={() => mode(false)}>
                Import code
              </button>
              <button aria-pressed={create} onClick={() => mode(true)}>
                Create subaccount
              </button>
            </nav>
            <form
              key={String(create)}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run({ type: 'bank', ...Object.fromEntries(f) });
                e.currentTarget.reset();
              }}
            >
              <label>
                Paystack bank code
                <input name="bank" required pattern="[0-9]{2,10}" />
              </label>
              {create ? (
                <>
                  <label>
                    Business name
                    <input required name="name" />
                  </label>
                  <label>
                    Account number
                    <input
                      type="password"
                      autoComplete="off"
                      name="number"
                      required
                      pattern="[0-9]{10}"
                    />
                  </label>
                </>
              ) : (
                <label>
                  Subaccount code
                  <input name="code" required placeholder="ACCT_…" />
                </label>
              )}
              <button disabled={!d.operator || busy} className="apply">
                Verify and register
              </button>
            </form>
          </section>
        </>
      )}
      {page === 'beneficiaries' && (
        <section>
          <header>
            <PanelTitle icon={Users}>Distribution beneficiaries</PanelTitle>
            <button
              className="apply"
              onClick={() =>
                patch({
                  members: [
                    ...c.members,
                    {
                      id: uid(),
                      name: 'New beneficiary',
                      kind: 'department',
                      status: 'active',
                      cap: 0,
                      period: 'month',
                      outlets: [],
                    },
                  ],
                })
              }
            >
              <Plus size={16} />
              Add beneficiary
            </button>
          </header>
          {!c.members.length && (
            <Empty icon={Users} title="No beneficiaries yet">
              Add a department, service, partner or reserve to start.
            </Empty>
          )}
          {c.members.map((m, i) => {
            const set = (x: Partial<typeof m>) =>
              patch({ members: c.members.map((t) => (t === m ? { ...m, ...x } : t)) });
            return (
              <article key={m.id}>
                <header>
                  <h3>
                    {i + 1} · {m.name}
                  </h3>
                  <small>{m.id}</small>
                </header>
                <div className="collection-fields">
                  <label>
                    Name
                    <input value={m.name} onChange={(e) => set({ name: e.target.value })} />
                  </label>
                  <label>
                    Type
                    <select
                      value={m.kind}
                      onChange={(e) => set({ kind: e.target.value as typeof m.kind })}
                    >
                      {choices(['department', 'reserve', 'service', 'partner'])}
                    </select>
                  </label>
                  <label>
                    Destination
                    <select
                      value={m.bank ?? ''}
                      onChange={(e) => set({ bank: e.target.value || undefined })}
                    >
                      <option value="">Internal reserve</option>
                      {d.banks.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.details.name} · {t.details.last}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Status
                    <select
                      value={m.status}
                      onChange={(e) => set({ status: e.target.value as typeof m.status })}
                    >
                      {choices(['active', 'suspended', 'archived'])}
                    </select>
                  </label>
                  <Limit item={m} set={set} />
                  <Dates item={m} set={set} />
                </div>
                <nav>
                  <small>Eligible outlets · empty allows all</small>
                  {d.outlets.map((t) => (
                    <button
                      key={t.id}
                      aria-pressed={m.outlets.includes(t.id)}
                      onClick={() => set({ outlets: toggle(m.outlets, t.id) })}
                    >
                      {t.nameI18n.en}
                    </button>
                  ))}
                </nav>
              </article>
            );
          })}
        </section>
      )}
      {['profiles', 'rules', 'fees', 'pool'].includes(page) && (
        <section>
          {profilePicker}
          {!profile && (
            <Empty icon={Boxes} title="No split profiles yet">
              Create a profile to start defining distributions.
            </Empty>
          )}
          {profile && page === 'profiles' && (
            <>
              <div className="collection-fields">
                <label>
                  Profile name
                  <input value={profile.name} onChange={(e) => update({ name: e.target.value })} />
                </label>
                <label>
                  Distribution method
                  <select
                    value={profile.route}
                    onChange={(e) => update({ route: e.target.value as Profile['route'] })}
                  >
                    {choices(['hybrid', 'central', 'native', 'ledger'])}
                  </select>
                </label>
                <label>
                  Remaining balance
                  <select
                    value={profile.remainder}
                    onChange={(e) => update({ remainder: e.target.value })}
                  >
                    {targets}
                  </select>
                </label>
              </div>
              <p>
                Hybrid uses native splits on eligible channels and verified central collection for
                conditional pool payments. Ledger records internal allocations only. Native requires
                compatible terms.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={profile.beforeDiscount}
                  onChange={() => update({ beforeDiscount: !profile.beforeDiscount })}
                />{' '}
                Calculate percentages before discount
              </label>
              <nav>
                Exclude from percentage base{' '}
                {(['tax', 'service', 'tip', 'delivery', 'fee'] as const).map((t) => (
                  <button
                    key={t}
                    aria-pressed={profile.exclude.includes(t)}
                    onClick={() => update({ exclude: toggle(profile.exclude, t) })}
                  >
                    {t}
                  </button>
                ))}
              </nav>
              <p>
                Excluded amounts remain in the balance. Processing fee exclusions require central
                routing.
              </p>
            </>
          )}
          {profile && page === 'rules' && (
            <>
              <p>
                Rules run in order. Thresholds use the payment amount. Percentage uses the eligible
                base, remaining uses the available balance, and excess uses the part above the
                threshold.
              </p>
              {profile.rules.map((r, i) => {
                const set = (x: Partial<Rule>) =>
                  update({ rules: profile.rules.map((t) => (t === r ? { ...r, ...x } : t)) });
                const move = (j: number) => {
                  const rules = [...profile.rules];
                  rules.splice(i, 1);
                  rules.splice(j, 0, r);
                  update({ rules });
                };
                return (
                  <article key={r.id}>
                    <header>
                      <h3>
                        {i + 1} · {r.name}
                      </h3>
                      <nav>
                        <button aria-label="Move up" disabled={!i} onClick={() => move(i - 1)}>
                          <ArrowUp size={16} />
                        </button>
                        <button
                          aria-label="Move down"
                          disabled={i === profile.rules.length - 1}
                          onClick={() => move(i + 1)}
                        >
                          <ArrowDown size={16} />
                        </button>
                        <button
                          aria-label="Remove rule"
                          onClick={() => update({ rules: profile.rules.filter((t) => t !== r) })}
                        >
                          <Trash2 size={16} />
                        </button>
                      </nav>
                    </header>
                    <Editor rule={r} set={set} targets={targets} />
                  </article>
                );
              })}
              <button
                onClick={() =>
                  update({
                    rules: [
                      ...profile.rules,
                      {
                        id: uid(),
                        name: 'New rule',
                        kind: 'percentage',
                        value: 0,
                        to: 'hotel',
                        above: 0,
                        through: 0,
                        enabled: true,
                        min: 0,
                        max: 0,
                        period: 'month',
                        cap: 0,
                        tiers: [],
                        conditions: [],
                        match: 'all',
                        stop: false,
                      },
                    ],
                  })
                }
              >
                <Plus size={16} />
                Add rule
              </button>
            </>
          )}
          {profile && page === 'fees' && (
            <>
              <label>
                Who covers the processing fees?
                <select
                  value={profile.fee}
                  onChange={(e) => update({ fee: e.target.value as Profile['fee'] })}
                >
                  {choices(['hotel', 'recipient', 'proportional', 'shared'])}
                </select>
              </label>
              {profile.fee === 'recipient' && (
                <label>
                  Fee bearer
                  <select
                    value={profile.bearer ?? ''}
                    onChange={(e) => update({ bearer: e.target.value })}
                  >
                    <option value="">Select beneficiary</option>
                    {targets}
                  </select>
                </label>
              )}
              <p>
                Choose a funded beneficiary. Equal sharing uses central settlement. Any fee
                shortfall puts the distribution on hold.
              </p>
            </>
          )}
          {profile && page === 'pool' && (
            <>
              <label>
                Virtual account strategy
                <select
                  value={profile.pool}
                  onChange={(e) => update({ pool: e.target.value as Profile['pool'] })}
                >
                  <option value="central">Collect centrally and verify</option>
                  <option value="dedicated">Dedicated percentage pool</option>
                </select>
              </label>
              <p>
                Dedicated pools require fixed whole percentages, gross amounts and a funded hotel
                remainder. Link only unused accounts already carrying the exact Paystack split.
                Retired bindings never enter general rotation.
              </p>
              {profile.pool === 'dedicated' && (
                <>
                  <button
                    disabled={busy}
                    onClick={() => run({ type: 'poolCode', profile: profile.id, config: c })}
                  >
                    Create Paystack percentage code
                  </button>
                  {d.accounts.map((t) => {
                    const link = c.pools.find((x) => x.account === t.id);
                    return (
                      <nav key={t.id}>
                        <b>
                          {t.bank} •••• {t.last}
                        </b>
                        {t.status} · {t.code ?? 'General pool'}
                        {link && link.profile !== profile.id ? (
                          'Assigned elsewhere'
                        ) : (
                          <label>
                            Paystack code
                            <input
                              placeholder="SPL_…"
                              value={link?.code ?? ''}
                              onChange={(e) =>
                                patch({
                                  pools: [
                                    ...c.pools.filter((x) => x !== link),
                                    ...(e.target.value
                                      ? [
                                          {
                                            profile: profile.id,
                                            account: t.id,
                                            code: e.target.value,
                                          },
                                        ]
                                      : []),
                                  ],
                                })
                              }
                            />
                          </label>
                        )}
                      </nav>
                    );
                  })}
                </>
              )}
            </>
          )}
        </section>
      )}
      {page === 'outlets' && (
        <section>
          <PanelTitle icon={MapPin}>Assign settlement profiles</PanelTitle>
          <p>
            Explicit outlet mappings take precedence over the hotel default. The order’s selling
            outlet determines the profile.
          </p>
          {!c.profiles.length && (
            <button className="apply" onClick={() => navigate('distribution/profiles')}>
              Set up a profile <ArrowRight size={15} />
            </button>
          )}
          {[{ id: '*', nameI18n: { en: 'Hotel default' } }, ...d.outlets].map((o) => (
            <header key={o.id}>
              <b>{o.nameI18n.en}</b>
              <select
                aria-label={o.nameI18n.en}
                value={c.mappings.find((m) => m.outlet === o.id)?.profile ?? ''}
                onChange={(e) =>
                  patch({
                    mappings: [
                      ...c.mappings.filter((m) => m.outlet !== o.id),
                      ...(e.target.value ? [{ outlet: o.id, profile: e.target.value }] : []),
                    ],
                  })
                }
              >
                <option value="">{o.id === '*' ? 'Unmapped' : 'Use default'}</option>
                {c.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </header>
          ))}
        </section>
      )}

      {page === 'simulator' && (
        <section>
          <PanelTitle icon={Activity}>Test a payment</PanelTitle>
          <p>
            Uses the current draft. No funds move. History replays up to 1,000 orders in one outlet
            using the selected channel and surface, before processing fees.
          </p>
          <h3>Order details</h3>
          <div className="collection-fields">
            <label>
              Outlet
              <select
                value={input.outlet}
                onChange={(e) => test({ ...input, outlet: e.target.value })}
              >
                <option value="">Choose outlet</option>
                {site}
              </select>
            </label>
            {Object.entries({
              channel: ['pool', 'instant', 'hosted', 'terminal', 'ussd', 'manual'],
              surface: ['guest', 'staff', 'desktop', 'mobile'],
              method: ['transfer', 'manual_pos', 'cash_on_delivery', 'manual_transfer', 'card'],
              type: ['pickup', 'room', 'table'],
              customer: ['new', 'returning', 'unknown'],
            }).map(([k, opts]) => (
              <label key={k}>
                {k.charAt(0).toUpperCase() + k.slice(1)}
                <select
                  value={String(input[k as keyof Sample])}
                  onChange={(e) => test({ ...input, [k]: e.target.value })}
                >
                  {choices(opts)}
                </select>
              </label>
            ))}
          </div>
          <h3>Payment breakdown</h3>
          <div className="collection-fields">
            {(['amount', 'fee', 'tax', 'discount', 'service', 'delivery', 'tip'] as const).map(
              (k) => (
                <Num
                  key={k}
                  name={k.charAt(0).toUpperCase() + k.slice(1) + ' (₦)'}
                  n={input[k]}
                  set={(v) => test({ ...input, [k]: v })}
                />
              ),
            )}
          </div>
          <h3>Optional filters</h3>
          <div className="collection-fields">
            {(['item', 'category'] as const).map((k) => (
              <label key={k}>
                {k.charAt(0).toUpperCase() + k.slice(1)} IDs
                <input
                  value={input[k].join(',')}
                  onChange={(e) =>
                    test({ ...input, [k]: e.target.value ? e.target.value.split(',') : [] })
                  }
                />
              </label>
            ))}
            <label>
              Payment time · UTC
              <input
                type="datetime-local"
                value={input.date?.slice(0, 16) ?? ''}
                onChange={(e) =>
                  test({
                    ...input,
                    date: e.target.value ? new Date(e.target.value + 'Z').toISOString() : undefined,
                  })
                }
              />
            </label>
          </div>
          <nav>
            <button
              className="apply"
              disabled={busy || !input.outlet}
              onClick={() => run({ type: 'preview', config: c, input })}
            >
              Simulate payment
            </button>
            <button
              disabled={busy || !input.outlet}
              onClick={() => run({ type: 'preview', config: c, input, history: dates })}
            >
              Replay period
            </button>
          </nav>
          {result &&
            ('entries' in result ? (
              <article className="ps-result">
                <h3>
                  {result.name} · {result.route}
                </h3>
                <p>
                  Eligible base <strong>{money(result.base)}</strong>
                </p>
                {result.entries.map((e, i) => (
                  <p key={i}>
                    {e.ruleName} → {e.name} <strong>{money(e.amount)}</strong>
                  </p>
                ))}
                {result.skipped.map((s) => (
                  <small key={s}>
                    {s}
                    <br />
                  </small>
                ))}
                {Object.entries(result.amounts).map(([id, n]) => (
                  <p key={id}>
                    <b>{result.entries.find((e) => e.id === id)?.name}</b> · Net{' '}
                    {money(n - result.charges[id])} · Fee {money(result.charges[id])}
                  </p>
                ))}
              </article>
            ) : (
              <article>
                {result.count} simulated · {result.failed} errors · {result.unmapped} unmapped
                {Object.entries(result.results).map(([id, v]) => (
                  <p key={id}>
                    {c.members.find((m) => m.id === id)?.name ?? 'Hotel'} · {money(v)}
                  </p>
                ))}
              </article>
            ))}
        </section>
      )}
      {page === 'settlements' && (
        <section>
          <header>
            <PanelTitle icon={ReceiptText}>Beneficiary statements</PanelTitle>
            <button disabled={!d.operator || busy} onClick={() => run({ type: 'sync' })}>
              Reconcile Paystack
            </button>
          </header>
          {d.report.length ? (
            <DistributionReport rows={d.report} download />
          ) : (
            <Empty title="No beneficiary statements for this period" />
          )}
        </section>
      )}
      {['transactions', 'exceptions'].includes(page) && (
        <section>
          <header>
            {reason}
            <label>
              Search this page
              <input value={query} onChange={(e) => find(e.target.value)} />
            </label>
          </header>
          {visibleRows.map((r) => {
            const action = (type: string, to = 'all', amount?: number) =>
              run({ type, ref: r.ref, to, amount });
            const disabled = busy || note.trim().length < 5;
            return (
              <article key={r.ref}>
                <header>
                  <b>
                    {r.number} · {money(r.amount)}
                  </b>
                  <span>
                    {r.plan.name} · {r.plan.route} · V{r.version}
                  </span>
                </header>
                <p>
                  {time(r.created)} · {r.channel} · {r.paid ? 'Captured' : 'Instruction'} · {r.ref}{' '}
                  {r.reference}
                </p>
                {r.issue && <p role="alert">{r.issue}</p>}
                {r.lines?.map((l) => (
                  <nav key={l.recipient}>
                    <strong>
                      {r.plan.entries.find((e) => e.id === l.recipient)?.name} · {money(l.amount)}
                    </strong>
                    {l.state} {l.transfer_ref} {l.evidence}
                    {l.state === 'due' && d.operator && !r.issue && (
                      <button disabled={disabled} onClick={() => action('request', l.recipient)}>
                        Request payout
                      </button>
                    )}
                    {l.state === 'scheduled' && d.operator && (
                      <button disabled={disabled} onClick={() => action('withdraw', l.recipient)}>
                        Cancel schedule
                      </button>
                    )}
                    {l.state === 'requested' && d.approver && l.maker !== d.user && !r.issue && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const due = new Date(String(new FormData(e.currentTarget).get('due')));
                          void run({
                            type: 'schedule',
                            ref: r.ref,
                            to: l.recipient,
                            due: due.toISOString(),
                          });
                        }}
                      >
                        <label>
                          Transfer time · device local time
                          <input type="datetime-local" name="due" required />
                        </label>
                        <button disabled={disabled}>Schedule transfer</button>
                      </form>
                    )}
                    {l.state === 'requested' && (
                      <>
                        {d.approver && l.maker !== d.user && !r.issue && (
                          <button
                            className="apply"
                            disabled={disabled}
                            onClick={() => action('release', l.recipient)}
                          >
                            Approve and transfer {money(l.amount)}
                          </button>
                        )}
                        {d.operator && (
                          <button
                            disabled={disabled}
                            onClick={() => action('withdraw', l.recipient)}
                          >
                            Withdraw
                          </button>
                        )}
                      </>
                    )}
                    {['failed', 'variance'].includes(l.state) && d.operator && (
                      <button
                        disabled={disabled}
                        onClick={() => action('acknowledge', l.recipient)}
                      >
                        Record review
                      </button>
                    )}
                  </nav>
                ))}
                <details>
                  <summary>Calculation and evidence</summary>
                  {r.plan.entries.map((e, i) => (
                    <p key={i}>
                      {e.name} · {e.ruleName} · {money(e.amount)}
                    </p>
                  ))}
                  <p>Recovered {money(r.recovered)}</p>
                  <pre>{JSON.stringify(r.plan, null, 2)}</pre>
                </details>
                {r.issue
                  ? d.approver && (
                      <button
                        disabled={disabled}
                        onClick={() => {
                          const n = prompt(
                            'Verified recovery (₦). Enter 0 if no recovery was needed.',
                          );
                          if (n !== null && n.trim())
                            void action('resolve', 'all', Math.round(Number(n) * 100));
                        }}
                      >
                        Record recovery
                      </button>
                    )
                  : d.operator && (
                      <button disabled={disabled} onClick={() => action('hold')}>
                        Hold for review
                      </button>
                    )}
              </article>
            );
          })}
          {!visibleRows.length && (
            <Empty
              title={
                query
                  ? 'No matching records on this page'
                  : page === 'exceptions'
                    ? 'No exceptions on this page'
                    : 'No distributions for this period.'
              }
            />
          )}
          <nav>
            <button disabled={!index} onClick={() => turn(index - 1)}>
              Previous
            </button>
            Page {index + 1}
            <button disabled={d.rows.length <= 100} onClick={() => turn(index + 1)}>
              Next
            </button>
          </nav>
        </section>
      )}
      {page === 'approvals' && (
        <section>
          <PanelTitle icon={ShieldCheck}>Review configuration</PanelTitle>
          <p>
            Only a different authorised reviewer can activate a submitted version. Review
            destinations, caps, thresholds, fee responsibility and outlet mappings.
          </p>
          {pending ? (
            <article>
              <strong>
                V{pending.version} · {user(pending.author)} ·{' '}
                {pending.config.enabled ? 'Enable' : 'Disable'} distribution
              </strong>
              {pending.config.members.map((m) => (
                <p key={m.id}>
                  {m.name} · {m.bank ?? 'Internal'} · {m.status}
                </p>
              ))}
              <details open>
                <summary>Proposed settings · amounts in kobo and rates in basis points</summary>
                <pre>{JSON.stringify(pending.config, null, 2)}</pre>
              </details>
              {reason}
              <nav>
                <button
                  className="apply"
                  disabled={
                    busy || !d.approver || note.trim().length < 5 || d.user === pending.author
                  }
                  onClick={() => run({ type: 'approve', version: pending.version })}
                >
                  <ShieldCheck size={16} />
                  Approve version
                </button>
                <button
                  disabled={busy || !d.approver || note.trim().length < 5}
                  onClick={() => run({ type: 'reject', version: pending.version })}
                >
                  Reject version
                </button>
              </nav>
            </article>
          ) : (
            <Empty icon={ShieldCheck} title="No pending proposals." />
          )}
          {d.versions.length > 0 && <h3>Version history</h3>}
          {d.versions.map((v) => (
            <details key={v.version}>
              <summary>
                V{v.version} · {v.status} · {time(v.created)} · {user(v.author)}
              </summary>
              <p>Reviewed by {user(v.reviewer) || '—'}</p>
              <pre>{JSON.stringify(v.config, null, 2)}</pre>
              <button onClick={() => patch(v.config)}>Use as draft</button>
            </details>
          ))}
        </section>
      )}
      {page === 'settings' && (
        <>
          <section>
            <PanelTitle icon={SlidersHorizontal}>Distribution controls</PanelTitle>
            <label>
              <input
                type="checkbox"
                checked={c.enabled}
                onChange={() => patch({ enabled: !c.enabled })}
              />
              Enable distribution on mapped outlets
            </label>
            <p>
              All changes require MFA. A different authorised reviewer must approve the version.
              Pausing blocks new instructions and payouts. Previously issued instructions can still
              settle.
            </p>
            {d.owner &&
              (['operators', 'approvers'] as const).map((k) => (
                <article key={k}>
                  <h3>Additional {k}</h3>
                  <small>
                    Eligible hotel-wide finance and admin accounts. Super admins already have
                    access.
                  </small>
                  {d.users.map((u) => (
                    <label key={u.id}>
                      <input
                        type="checkbox"
                        checked={c[k].includes(u.id)}
                        onChange={() => patch({ [k]: toggle(c[k], u.id) })}
                      />
                      {u.name}
                    </label>
                  ))}
                </article>
              ))}
          </section>
          <section>
            <PanelTitle icon={History}>Audit trail</PanelTitle>
            {!d.history.length && <Empty title="No configuration events yet" />}
            {d.history.map((h) => (
              <p className="ps-event" key={h.id}>
                {time(h.created)} · <b>{user(h.actor)}</b> · {h.action} · {h.subject} · {h.note}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
