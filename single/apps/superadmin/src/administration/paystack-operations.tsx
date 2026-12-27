import { PaystackLab } from './paystack-lab.js';
import { PoolGeneration } from './pool-generation.js';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ShieldCheck,
  Landmark,
  TriangleAlert,
  ArrowRight,
  ListChecks,
  Webhook,
  Clock3,
  Receipt,
  Smartphone,
  KeyRound,
  Wallet,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { Collections, type Tab, type Snapshot } from './collections.js';
import { adminPages, type OwnerSection } from './navigation-data.js';
import { Metric, WorkspaceHeader, PanelTitle, type Navigate } from './paystack-workspace.js';
import './collections.css';

type Props = { propertyId: string; section: OwnerSection; navigate: Navigate };
const tabs: Record<string, Tab> = {
  settings: 'Settings',
  channels: 'Channels',
  pool: 'Account pool',
  terminals: 'Terminals',
  transactions: 'Activity',
  exceptions: 'Exceptions',
  reconciliation: 'Reconciliation',
  wallets: 'Guest wallets',
};
export function PaystackOperationsPage(props: Props) {
  if (props.section.startsWith('paystack-lab/')) return <PaystackLab {...props} />;
  const page = props.section.split('/')[1]!;
  if (page === 'generation') return <PoolGeneration {...props} />;
  return tabs[page] ? (
    <Collections {...props} initialTab={tabs[page]} />
  ) : (
    <Operations {...props} page={page} />
  );
}
type Row = Record<string, string | number | null>;
type Inventory = { id: string; name: string; last: string; bank: string; eligible: boolean };
type Summary = {
  health: {
    current: boolean;
    verified: boolean;
    counts: {
      ready: number;
      bound: number;
      cooling: number;
      busy: number;
      quarantine: number;
      blocked: number;
      inUse: number;
      peak: number;
      last: string | null;
      last_ok: string | null;
      failures: number;
      unavailable: number;
    };
    diagnostic?: {
      checked: string;
      result: {
        environment: string;
        signing: boolean;
        endpoint: boolean;
        missing: string[];
        errors: string[];
        delivered: boolean;
        providers: string[];
        devices: { terminal_id: string; name?: string }[];
        banks: { code: string; name: string; verified: boolean; active: boolean; last: string }[];
      };
    };
  };
  alerts: string[];
  inbox: Row[];
  incidents: Row[];
  terminals: Row[];
  statements: Row[];
  credits: Row[];
  reserves: Row[];
  activity: Row[];
  preferences: Row[];
  scheduled: Row[];
  cases: {
    id: string;
    ref: string;
    mine: boolean;
    state: string;
    created: string;
    note: string;
    plan: { lines: { order: string; amount: number }[]; member?: string; deposit: number };
    refund: number;
    evidence: string;
    amount: number;
    maker: string;
    checker: string;
  }[];
};
const money = (n: number) =>
  '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = (x: string | null) => (x ? new Date(x).toLocaleString('en-GB') : '—');
function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return rows.length ? (
    <div className="ps-table">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No records to show.</p>
  );
}
function Operations({ propertyId: p, section, page, navigate }: Props & { page: string }) {
  const path = '/api/v1/admin/properties/' + p;
  const [days, period] = useState(30),
    [busy, lock] = useState(false),
    [note, tell] = useState(''),
    [failed, fail] = useState(false);
  const [inventory, list] = useState<Inventory[]>([]),
    [cursor, turn] = useState(1),
    [search, filter] = useState('');
  const q = useQuery({
    queryKey: ['ps-ops', p, days],
    queryFn: () => ownerApi<Summary>(path + '/paystack-ops?days=' + days),
    refetchInterval: 30000,
  });
  const snap = useQuery({
    queryKey: ['collections', p],
    queryFn: () => ownerApi<Snapshot>(path + '/collections'),
    refetchInterval: 30000,
  });
  const refresh = () => Promise.all([q.refetch(), snap.refetch()]);
  async function act(body: Record<string, unknown>) {
    if (busy) return;
    lock(true);
    tell('');
    fail(false);
    try {
      const r = await ownerApi<{ message?: string; items?: Inventory[] }>(path + '/paystack-ops', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (r?.items) list(r.items);
      if (body.type === 'import') list([]);
      tell(
        r?.message ??
          (r?.items
            ? r.items.length + ' provider accounts found.'
            : 'Action processed. Review the updated results.'),
      );
      await refresh();
    } catch (e) {
      fail(true);
      tell(e instanceof Error ? e.message : 'Could not complete this action.');
    } finally {
      lock(false);
    }
  }
  if (q.isError || snap.isError)
    return (
      <div role="alert">
        Payment data unavailable. <button onClick={() => void refresh()}>Retry</button>
      </div>
    );
  if (!q.data || !snap.data) return <p role="status">Checking payment operations…</p>;
  const d = q.data,
    s = snap.data,
    policy = s.policy,
    h = d.health,
    c = h.counts,
    report = h.diagnostic?.result;
  const nav = (key: keyof typeof adminPages) => (
    <button onClick={() => navigate(key)}>
      {adminPages[key]}
      <ArrowRight size={15} />
    </button>
  );
  const button = (
    label: string,
    type: string,
    data: Record<string, unknown> = {},
    confirmText?: string,
  ) => (
    <button
      disabled={busy}
      onClick={() => {
        if (!confirmText || confirm(confirmText)) void act({ type, ...data });
      }}
    >
      {label}
    </button>
  );
  function grid(rows: Row[], cols: Record<string, string>, action?: (r: Row) => ReactNode) {
    return (
      <Table
        headers={[...Object.values(cols), ...(action ? ['Action'] : [])]}
        rows={rows
          .filter(
            (r) =>
              !search ||
              Object.values(r).some((v) =>
                String(v ?? '')
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              ),
          )
          .map((r) => [
            ...Object.keys(cols).map((k) =>
              ['updated', 'due', 'oldest', 'received', 'at'].includes(k)
                ? time(r[k] as string)
                : ['amount', 'net', 'fees', 'gross'].includes(k) && r[k] != null
                  ? money(Number(r[k]))
                  : r[k],
            ),
            ...(action ? [action(r)] : []),
          ])}
      />
    );
  }
  const overview = page === 'overview',
    readiness = page === 'readiness',
    health = page === 'health',
    jobs = page === 'jobs',
    statements = page === 'statements',
    devices = page === 'devices';
  const inflow = d.credits.reduce((sum, r) => sum + Number(r.gross), 0);
  return (
    <div className="collections-page ps-ops">
      <WorkspaceHeader
        title={adminPages[section as keyof typeof adminPages]}
        area="Paystack"
        enabled={policy.enabled}
        status={policy.enabled ? 'Collections on' : 'Collections off'}
        description={
          overview
            ? 'Track verified credits, account capacity and items requiring attention.'
            : 'Review payment operations for this property. Times use your device clock.'
        }
        refresh={() => void refresh()}
        fetching={q.isFetching || snap.isFetching}
      >
        {overview ? nav('paystack/settings') : nav('paystack/overview')}
      </WorkspaceHeader>
      {note && (
        <div className="ps-callout" role={failed ? 'alert' : 'status'}>
          {note}
        </div>
      )}
      {(statements || overview || devices) && (
        <div className="ps-period">
          <Clock3 size={16} />
          <label>
            Activity period
            <select value={days} onChange={(e) => period(+e.target.value)}>
              {[1, 7, 30, 90, 180, 365].map((n) => (
                <option value={n} key={n}>
                  Last {n === 1 ? '24 hours' : n + ' days'}
                </option>
              ))}
            </select>
          </label>
          {statements &&
            button(
              'Match settlements',
              'history',
              { days },
              'Match settlement records for the selected period?',
            )}
        </div>
      )}
      {(overview || health || jobs || readiness) && (
        <div className="collection-stats">
          <Metric
            name="Free accounts"
            value={c.ready}
            hint={'General pool · target ' + policy.target}
            icon={Landmark}
            open={() => navigate('paystack/pool')}
          />
          <Metric
            name="In use"
            value={c.busy}
            hint={c.cooling + ' cooling down'}
            icon={Activity}
            open={() => navigate('paystack/transactions')}
          />
          <Metric
            name="Failed events"
            value={c.failures}
            hint="Open webhook inbox"
            icon={Webhook}
            open={() => navigate('paystack-system/webhooks')}
          />
          <Metric
            name="Alerts"
            value={d.alerts.length}
            hint="Review open issues"
            icon={TriangleAlert}
            open={() => navigate('paystack-system/alerts')}
          />
        </div>
      )}
      {(overview || page === 'alerts') && (
        <section>
          <PanelTitle icon={TriangleAlert}>Needs attention</PanelTitle>
          {d.alerts.map((a) => (
            <p key={a} role="alert">
              {a}
            </p>
          ))}
          {!d.alerts.length && <p>No current operations alerts. Check activation separately.</p>}
          <div className="ops-actions">
            {nav('paystack-system/readiness')}
            {nav('paystack/refunds')}
            {nav('paystack-system/jobs')}
          </div>
        </section>
      )}
      {page === 'alerts' && (
        <section>
          <PanelTitle icon={ShieldCheck}>Refunds & disputes</PanelTitle>
          {grid(d.incidents, {
            updated: 'Last event',
            ref: 'Reference',
            kind: 'Type',
            external_id: 'Provider ID',
            status: 'Status',
            amount: 'Amount',
          })}
        </section>
      )}
      {(overview || statements) && (
        <section>
          <PanelTitle icon={Receipt}>Incoming credits · {money(inflow)}</PanelTitle>
          <p>Includes funds awaiting review. Unknown fees are excluded from fee totals.</p>
          {grid(d.credits, {
            channel: 'Channel',
            state: 'State',
            n: 'Payments',
            gross: 'Gross',
            fees: 'Known fees',
            unpriced: 'Missing fees',
          })}
          <div className="ops-actions">
            {nav('paystack/transactions')}
            {nav('paystack/reconciliation')}
            {nav('distribution/overview')}
          </div>
        </section>
      )}
      {statements && (
        <section>
          <PanelTitle icon={Wallet}>Beneficiary statement</PanelTitle>
          {grid(d.statements, {
            beneficiary: 'Beneficiary',
            recipient: 'Recipient',
            state: 'Status',
            route: 'Route',
            payments: 'Payments',
            net: 'Allocated',
            fees: 'Transfer fees',
            oldest: 'Oldest',
            holds: 'On hold',
          })}
        </section>
      )}
      {readiness && (
        <section>
          <PanelTitle icon={ShieldCheck}>Activation checklist</PanelTitle>
          <p>
            Checks use the saved key and never enable payments. Run diagnostics after any key
            change. A signed event is required within 24 hours.
          </p>
          <div className="ops-actions">
            {button('Run diagnostics', 'diagnose')}
            {button('Ping webhook', 'ping')}
            {nav('payments/providers')}
            {nav('paystack/settings')}
          </div>
          <Table
            headers={['Check', 'Status', 'Details']}
            rows={(
              [
                [
                  'API key',
                  s.configured,
                  report?.environment ?? 'Save a provider key and run diagnostics',
                ],
                ['Diagnostics current', h.current, time(h.diagnostic?.checked ?? null)],
                ['Webhook URL', report?.endpoint, 'Enabled endpoint for this property'],
                [
                  'Subscriptions',
                  report && !report.missing.length,
                  report?.missing.join(', ') || 'Check event subscriptions',
                ],
                ['Signed event received', h.verified, time(c.last_ok)],
                ['Inbox clear', !c.failures, c.failures + ' failed events'],
                [
                  'General pool',
                  c.ready > 0,
                  c.ready + ' free accounts · needed for pool transfers',
                ],
                [
                  'Preferred bank',
                  report?.providers.includes(policy.provider),
                  report?.providers.join(', ') || 'Check account providers',
                ],
              ] as const
            ).map(([name, ok, info]) => [
              name,
              <span className="ps-state" data-active={!!ok}>
                {ok ? 'Passed' : 'Check'}
              </span>,
              info,
            ])}
          />
          {report && (
            <p>
              Dedicated signing secret {report.signing ? 'configured' : 'absent'} · Webhook ping{' '}
              {report.delivered ? 'acknowledged' : 'unconfirmed'}.{' '}
              {report.errors.length ? 'Unavailable checks — ' + report.errors.join(', ') : ''}
            </p>
          )}
          <h3>Provider subaccounts</h3>
          <Table
            headers={['Business', 'Code', 'Account', 'Verified', 'Active']}
            rows={(report?.banks ?? []).map((b) => [
              b.name,
              b.code,
              '•••• ' + b.last,
              b.verified ? 'Yes' : 'No',
              b.active ? 'Yes' : 'No',
            ])}
          />
          {nav('distribution/banks')}
        </section>
      )}
      {(health || jobs) && (
        <section>
          <PanelTitle icon={Activity}>Collection health</PanelTitle>
          <Table
            headers={['Signal', 'Latest value']}
            rows={[
              ['Webhook received', time(c.last)],
              ['Webhook processed', time(c.last_ok)],
              ['Last settlement check', time(s.settlement?.createdAt ?? null)],
              ['Last reconciliation', time(s.health?.last_verified ?? null)],
              ['Split-bound accounts', c.bound + ' total · ' + c.inUse + ' available'],
              ['Quarantined', c.quarantine],
              ['Suspended or held in reserve', c.blocked],
              ['Reservation failures', c.unavailable],
              ['Peak orders over 12½ hours in the past week', c.peak],
              ['Free capacity thresholds', 'Critical ' + policy.critical + ' · Low ' + policy.low],
            ]}
          />
          <div className="ops-actions">
            {nav('paystack/inventory')}
            {nav('paystack/statements')}
            {nav('paystack-system/webhooks')}
          </div>
        </section>
      )}
      {health && (
        <section>
          <PanelTitle icon={Landmark}>Test availability</PanelTitle>
          <p>
            Check how many general accounts can accept an amount after the reuse safeguards. This
            check reserves nothing.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act({
                type: 'availability',
                amount: Math.round(Number(new FormData(e.currentTarget).get('amount')) * 100),
              });
            }}
          >
            <label>
              Amount (₦)
              <input name="amount" required type="number" min=".01" step=".01" />
            </label>
            <button disabled={busy}>Check capacity</button>
          </form>
        </section>
      )}
      {jobs && (
        <section>
          <PanelTitle icon={Clock3}>Scheduled payouts</PanelTitle>
          {grid(d.scheduled, {
            ref: 'Reference',
            recipient: 'Recipient',
            due: 'Due',
            state: 'State',
          })}
        </section>
      )}
      {['webhooks', 'audit', 'devices', 'jobs'].includes(page) && (
        <input
          type="search"
          aria-label="Filter records"
          placeholder="Filter displayed records"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
      )}
      {page === 'audit' && (
        <section>
          <PanelTitle icon={ListChecks}>Last 100 actions</PanelTitle>
          {grid(d.activity, { at: 'Time', actor: 'Staff', action: 'Action', subject: 'Subject' })}
        </section>
      )}
      {page === 'webhooks' && (
        <section>
          <PanelTitle icon={Webhook}>Signed events</PanelTitle>
          <p>
            Latest 200 events, failures first. Replaying sends the saved event through verification
            again.
          </p>
          {grid(
            d.inbox,
            {
              received: 'Received',
              kind: 'Event',
              ref: 'Reference',
              state: 'State',
              attempts: 'Attempts',
              duplicates: 'Duplicates',
              error: 'Issue',
            },
            (r) =>
              r.state === 'failed'
                ? button('Replay', 'replay', { id: r.id }, 'Retry this failed event?')
                : '—',
          )}
        </section>
      )}
      {devices && (
        <>
          <section>
            <PanelTitle icon={Smartphone}>Terminal discovery</PanelTitle>
            <div className="ops-actions">
              {button('Discover devices', 'diagnose')}
              {nav('paystack/terminals')}
            </div>
            <Table
              headers={['Terminal', 'Name', 'Outlet', 'Check', 'Default']}
              rows={(report?.devices ?? []).flatMap((t) => {
                const mapped = policy.terminals.filter((m) => m.terminal === t.terminal_id);
                return (mapped.length ? mapped : [null]).map((m) => [
                  t.terminal_id,
                  t.name,
                  m ? s.outlets.find((o) => o.id === m.outlet)?.name : 'Unmapped',
                  button('Check presence', 'presence', { terminal: t.terminal_id }),
                  !m
                    ? '—'
                    : d.preferences.some((a) => a.outlet === m.outlet && a.terminal === m.terminal)
                      ? 'Preferred'
                      : button('Make default', 'preference', m),
                ]);
              })}
            />
          </section>
          <section>
            <PanelTitle icon={Receipt}>Terminal requests</PanelTitle>
            {grid(
              d.terminals,
              {
                updated: 'Updated',
                terminal: 'Terminal',
                cashier: 'Cashier',
                number: 'Order',
                amount: 'Amount',
                status: 'Delivery',
                ref: 'Reference',
              },
              (r) => button('Check delivery', 'delivery', { ref: r.ref }),
            )}
          </section>
        </>
      )}
      {page === 'inventory' && (
        <section>
          <PanelTitle icon={KeyRound}>Dedicated account inventory</PanelTitle>
          <p>
            Sync the live inventory and verify each beneficiary before import.{' '}
            {nav('paystack-lab/inventory')}
          </p>
          <p>
            Import verified corporate accounts only. Paystack details are checked again before each
            import.
          </p>
          <div className="ops-actions">
            <label>
              Page
              <input
                type="number"
                min="1"
                max="500"
                value={cursor}
                onChange={(e) => {
                  turn(Number(e.target.value));
                  list([]);
                }}
              />
            </label>
            {button('Fetch accounts', 'inventory', { page: cursor })}
            {nav('paystack/pool')}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ids = new FormData(e.currentTarget).getAll('ids');
              if (ids.length && confirm('Import ' + ids.length + ' selected accounts?'))
                void act({ type: 'import', ids });
            }}
          >
            <Table
              headers={['Select', 'ID', 'Account name', 'Bank', 'Number']}
              rows={inventory.map((a) => [
                <input
                  type="checkbox"
                  name="ids"
                  value={a.id}
                  disabled={!a.eligible}
                  aria-label={'Select ' + a.id}
                />,
                a.id,
                a.name,
                a.bank,
                '•••• ' + a.last,
              ])}
            />
            {!!inventory.length && <button disabled={busy}>Import selected (up to 50)</button>}
          </form>
        </section>
      )}
      {(page === 'inventory' || jobs) && (
        <section>
          <PanelTitle icon={Clock3}>Provisioning queue</PanelTitle>
          {grid(d.reserves, { updated: 'Updated', customer: 'Customer', state: 'Status' }, (r) =>
            r.state === 'done'
              ? '—'
              : button('Verify import', 'reserveCheck', { customer: r.customer }),
          )}
        </section>
      )}
      {page === 'refunds' && (
        <>
          <section>
            <PanelTitle icon={Receipt}>Allocate a reviewed credit</PanelTitle>
            <p>
              Enter each order number and its amount in naira on a separate line. The allocations,
              deposit and refund must equal the credit. A second administrator must approve.
            </p>
            <form
              className="ops-plan"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  naira = (n: string) => Math.round(Number(n) * 100);
                const lines = String(f.get('orders'))
                  .split(/\n/)
                  .filter((x) => x.trim())
                  .map((x) => {
                    const [order, v, ...rest] = x.trim().split(/\s+/);
                    return { order, amount: rest.length ? NaN : naira(v ?? '') };
                  });
                const refund = naira(String(f.get('refund'))),
                  deposit = naira(String(f.get('deposit') ?? 0)),
                  credit = f.get('credit');
                if (
                  lines.some((l) => !(l.amount > 0)) ||
                  lines.reduce((a, b) => a + b.amount, deposit + refund) !==
                    s.exceptions.find((x) => x.id === credit)?.amount
                ) {
                  fail(true);
                  tell('Check each line and allocate the exact credit amount.');
                  return;
                }
                void act({
                  type: 'propose',
                  credit,
                  lines,
                  refund,
                  deposit,
                  member: f.get('member') || undefined,
                  note: f.get('note'),
                });
              }}
            >
              <label>
                Unmatched credit
                <select name="credit" required defaultValue="">
                  <option value="">Choose a credit</option>
                  {s.exceptions
                    .filter((x) => x.state === 'review')
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.ref} · {money(x.amount)} · {x.reason}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Order number and amount
                <textarea rows={3} name="orders" placeholder="3E57-20261223-0008  1500.00" />
              </label>
              <label>
                Return to sender (₦)
                <input type="number" name="refund" min={0} step=".01" defaultValue={0} />
              </label>
              {policy.wallets && (
                <>
                  <label>
                    Member code
                    <input name="member" />
                  </label>
                  <label>
                    Guest deposit (₦)
                    <input type="number" name="deposit" min={0} step=".01" defaultValue={0} />
                  </label>
                </>
              )}
              <label>
                Reason
                <input name="note" minLength={5} maxLength={240} required />
              </label>
              <button disabled={busy} className="apply">
                Submit for review
              </button>
            </form>
          </section>
          <section>
            <PanelTitle icon={ListChecks}>Approval & refund tracking</PanelTitle>
            {!d.cases.length && <p>No proposals to review.</p>}
            {d.cases.map((x) => (
              <article key={x.id}>
                <h3>
                  {x.ref} · {money(x.amount)} <span className="ps-state">{x.state}</span>
                </h3>
                <p>
                  {time(x.created)} · {x.maker} · {x.note}
                </p>
                {x.plan.lines.map((l) => (
                  <p key={l.order}>
                    {l.order} · {money(l.amount)}
                  </p>
                ))}
                <p>
                  Refund {money(x.refund)} {x.evidence} · Deposit {money(x.plan.deposit)}{' '}
                  {x.plan.member} {x.checker ? ' · Reviewed by ' + x.checker : ''}
                </p>
                <div className="ops-actions">
                  {(x.state === 'proposed'
                    ? x.mine
                      ? ['reject']
                      : ['approve', 'reject']
                    : ['refund_pending', 'refund_failed'].includes(x.state)
                      ? ['checkRefund']
                      : []
                  ).map((type) => (
                    <button
                      key={type}
                      disabled={busy}
                      onClick={() => {
                        const reason = prompt('Record a reason (5–240 characters)');
                        if (reason && confirm(type + ' · ' + x.ref + ' · ' + money(x.amount) + '?'))
                          void act({ type, id: x.id, note: reason });
                      }}
                    >
                      {type === 'checkRefund'
                        ? 'Check refund'
                        : type === 'approve'
                          ? 'Approve allocation'
                          : 'Reject'}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
