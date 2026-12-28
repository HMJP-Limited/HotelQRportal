import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Cable,
  CircleOff,
  CreditCard,
  KeyRound,
  ListChecks,
  Plus,
  ReceiptText,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Wallet,
  Webhook,
  Zap,
  Landmark,
  ShieldCheck,
  TriangleAlert,
  ArrowDownUp,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { useSettingsGuard } from './settings-studio.js';
import {
  Empty,
  Endpoint,
  Metric,
  PanelTitle,
  WorkspaceHeader,
  type Navigate,
} from './paystack-workspace.js';
import './collections.css';

const numbers = {
  largeExcessPercent: 'Large excess alert (%)',
  validity: 'Payment window (minutes)',
  paid: 'Paid cooldown (minutes)',
  unpaid: 'Other outcomes (minutes)',
  same: 'Block same amount (minutes)',
  target: 'Initial target',
  limit: 'Maximum accounts',
  batch: 'Expansion batch',
  critical: 'Critical availability threshold',
  low: 'Low availability threshold',
};
const methods = {
  manual_pos: 'Manual POS',
  manual_transfer: 'Manual transfer',
  cash_on_delivery: 'Cash',
  room_charge: 'Room charge',
  card: 'Hosted checkout',
  transfer: 'Direct transfer',
  ussd: 'USSD',
  terminal: 'Paystack POS',
};
type Rule = { outlet: string; surface: string; methods: string[] };
type Policy = Record<keyof typeof numbers, number> & {
  windows: { outlet: string; type: string; minutes: number }[];
  autoAssign: boolean;
  printSender: boolean;
  printReference: boolean;
  settlements: boolean;
  rulesOnly: boolean;
  enabled: boolean;
  mode: string;
  provider: string;
  code: string;
  version: number;
  print: boolean;
  autoExpand: boolean;
  wallets: boolean;
  rules: Rule[];
  terminals: { outlet: string; terminal: string }[];
};
type Credit = {
  expected?: { amount: number; orderId: string };
  ref: string;
  amount: number;
  channel: string;
  state: string;
  paidAt: string;
  id: string;
  fee: number | null;
  reason: string;
  orderId: string;
  proposedOrder?: string;
};
type Allocation = {
  ref: string;
  accountId: string;
  orderId: string;
  amount: number;
  mode: string;
  expires: string;
  state: string;
  createdAt: string;
};
export type Snapshot = {
  held?: boolean;
  settlement?: {
    createdAt: string;
    action: string;
    after?: { matched: number; conflicts: number };
  };
  reserve: { customer: string; state: string }[];
  health?: { failed: boolean; last_verified: string };
  balances: { memberId: string; _sum: { amount: number } }[];
  configured: boolean;
  policy: Policy;
  outlets: { id: string; name: string }[];
  orders: { id: string; number: string }[];
  classic: string[];
  accounts: {
    id: string;
    name: string;
    number: string;
    bank: string;
    status: string;
    memberId?: string;
    availableAt: string;
  }[];
  credits: Credit[];
  history: Allocation[];
  allocations: Allocation[];
  exceptions: Credit[];
  totals: {
    state: string;
    channel: string;
    _count: number;
    _sum: { amount: number; fee: number | null };
  }[];
};
const money = (v: number) => '₦' + (v / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
const date = (v: string) => new Date(v).toLocaleString('en-GB');
const tabs = {
  Settings: Settings2,
  Channels: Cable,
  'Account pool': Landmark,
  Terminals: CreditCard,
  Activity,
  Exceptions: TriangleAlert,
  Reconciliation: ListChecks,
  'Guest wallets': Wallet,
};
export type Tab = keyof typeof tabs;
const groups = [
  {
    name: 'Payment channels',
    icon: SlidersHorizontal,
    items: [
      ['enabled', 'Direct collections', 'Enable Paystack and channel rules.'],
      ['rulesOnly', 'Always apply channel rules', 'Enforce rules even with collections off.'],
      [
        'autoAssign',
        'Assign accounts at checkout',
        'Include manual POS when direct transfer is allowed.',
      ],
    ],
  },
  {
    name: 'Checks & receipts',
    icon: ReceiptText,
    items: [
      ['print', 'Guest Check instructions', 'Print active transfer details.'],
      ['printSender', 'Sender details', 'Show the bank and masked account on receipts.'],
      ['printReference', 'Transfer reference', 'Include the Paystack reference on receipts.'],
    ],
  },
  {
    name: 'Account automation',
    icon: Zap,
    items: [
      ['settlements', 'Match settlements', 'Check Paystack payouts every six hours.'],
      ['autoExpand', 'Expand account pool', 'Activate verified reserves automatically.'],
      ['wallets', 'Guest deposits', 'Accept deposits from registered guests.'],
    ],
  },
] as const;
export function Collections({
  propertyId: p,
  navigate,
  initialTab,
}: {
  initialTab?: Tab;
  propertyId: string;
  navigate: Navigate;
}) {
  const path = '/api/v1/admin/properties/' + p + '/collections';
  const [tab, show] = useState<Tab>(initialTab ?? 'Settings'),
    [draft, edit] = useState<Policy>(),
    [busy, lock] = useState(false),
    [notice, tell] = useState(''),
    [failed, setFailed] = useState(false),
    [outlet, scope] = useState('*'),
    [search, find] = useState('');
  useSettingsGuard(!!draft, busy);
  const q = useQuery({
    queryKey: ['collections', p],
    staleTime: 0,
    queryFn: () => ownerApi<Snapshot>(path),
    refetchInterval: 30000,
  });
  const d = q.data;
  if (!d)
    return (
      <p role="status">
        {q.isError
          ? 'Cannot load payment settings. Check your access.'
          : 'Loading Paystack collections…'}
      </p>
    );
  const policy = draft ?? d.policy;
  const change = (patch: Partial<Policy>) => edit({ ...policy, ...patch });
  async function submit(body: object, save = false) {
    if (busy) return;
    lock(true);
    tell('');
    setFailed(false);
    try {
      await ownerApi(path + (save ? '/settings' : '/action'), {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (save) edit(undefined);
      await q.refetch();
      tell(save ? 'Payment settings saved.' : 'Request processed. Check the updated status.');
    } catch (e) {
      setFailed(true);
      tell(e instanceof Error ? e.message : 'Could not complete this action.');
    } finally {
      lock(false);
    }
  }
  const pool = d.accounts.filter((a) => !a.memberId);
  const live = (id: string) => d.allocations.find((a) => a.accountId === id);
  const ready = pool.filter(
    (a) => a.status === 'active' && !live(a.id) && Date.parse(a.availableAt) <= Date.now(),
  ).length;
  const order = (id: string) => d.orders.find((o) => o.id === id)?.number ?? '—';
  const terminalOutlet = (id: string) => d.outlets.find((o) => o.id === id)?.name;
  const callback = location.origin + '/api/v1/payments/paystack/' + p;
  const outlets = d.outlets.map((o) => (
    <option key={o.id} value={o.id}>
      {o.name}
    </option>
  ));
  const filtered = (a: unknown) =>
    JSON.stringify(a).toLowerCase().includes(search.trim().toLowerCase());
  const open = (name: Tab) => {
    show(name);
    find('');
  };
  const accounts = d.accounts.filter(
    (a) => !!a.memberId === (tab === 'Guest wallets') && filtered(a),
  );
  const history = d.history.filter((a) => filtered({ ...a, number: order(a.orderId) }));
  const credits = (tab === 'Exceptions' ? d.exceptions : d.credits).filter(filtered);
  const numeric = (keys: (keyof typeof numbers)[]) =>
    keys.map((k) => (
      <label key={k}>
        {numbers[k]}
        <input
          type="number"
          min="1"
          value={policy[k]}
          onChange={(e) => change({ [k]: Number(e.target.value) })}
        />
      </label>
    ));
  return (
    <div className="collections-page">
      <WorkspaceHeader
        area="Paystack"
        title="Collections & reconciliation"
        enabled={d.policy.enabled}
        status={d.policy.enabled ? 'Collections on' : 'Collections off'}
        description={
          d.configured
            ? 'Gateway key stored. Manage payment channels and match incoming funds.'
            : 'Manage payment channels, monitor transfers and match incoming funds.'
        }
        fetching={q.isFetching}
        refresh={() => void q.refetch()}
      >
        <button onClick={() => navigate('paystack-system/readiness')}>
          <ShieldCheck size={16} />
          Activation checks
        </button>
        {tab === 'Exceptions' && (
          <button onClick={() => navigate('paystack/refunds')}>Allocate & review refunds</button>
        )}
        {tab === 'Account pool' && (
          <button onClick={() => navigate('paystack/generation')}>DVA generation</button>
        )}
        {tab === 'Account pool' && (
          <button onClick={() => navigate('paystack/inventory')}>Import accounts</button>
        )}
        {tab === 'Terminals' && (
          <button onClick={() => navigate('paystack/devices')}>Discover terminals</button>
        )}
        {d.configured && (
          <button className="apply" onClick={() => navigate('payments/providers')}>
            <KeyRound size={16} />
            Payment providers
          </button>
        )}
      </WorkspaceHeader>
      {d.held && (
        <div className="ps-callout">
          <ShieldCheck size={18} />
          <span>Compliance hold · Direct collections and live generation are disabled.</span>
          <button onClick={() => navigate('paystack-lab/compliance')}>Review checklist</button>
        </div>
      )}
      {!d.configured && (
        <div className="ps-callout">
          <KeyRound size={18} />
          <span>
            <strong>Gateway key required.</strong> Add your Paystack key before enabling
            collections.
          </span>
          <button onClick={() => navigate('payments/providers')}>
            Set up provider <ArrowRight size={15} />
          </button>
        </div>
      )}
      <div className="collection-stats">
        <Metric
          name="Pool size"
          icon={Landmark}
          value={
            <>
              {pool.length} <em>/ {policy.target}</em>
            </>
          }
          hint="Accounts against target"
          open={() => open('Account pool')}
        />
        <Metric
          name="Available"
          icon={ShieldCheck}
          value={ready}
          hint="Ready to assign"
          open={() => open('Account pool')}
        />
        <Metric
          name="Open requests"
          icon={ArrowDownUp}
          value={d.allocations.length}
          hint="Active allocations"
          open={() => open('Activity')}
        />
        <Metric
          name="For review"
          icon={TriangleAlert}
          value={money(d.exceptions.reduce((s, r) => s + r.amount, 0))}
          hint={d.exceptions.length + ' unmatched credit' + (d.exceptions.length === 1 ? '' : 's')}
          open={() => open('Exceptions')}
        />
      </div>
      {ready < d.policy.low && d.policy.enabled && d.policy.mode === 'pool' && (
        <p role="alert">Pool below reserve threshold. No automatic switch to instant accounts.</p>
      )}
      {d.health && (
        <p role="status">
          {d.health.failed ? 'Pool paused · verification failed' : 'Last reconciliation'}{' '}
          {d.health.last_verified && date(d.health.last_verified)}
        </p>
      )}
      <nav className="ps-tabs" aria-label="Paystack workspace">
        {(Object.keys(tabs) as Tab[]).map((t) => {
          const Icon = tabs[t];
          return (
            <button key={t} aria-pressed={tab === t} onClick={() => open(t)}>
              <Icon size={16} />
              {t}
            </button>
          );
        })}
      </nav>
      {notice && <p role={failed ? 'alert' : 'status'}>{notice}</p>}
      {draft && (
        <header className="ps-draft">
          <strong>Unsaved changes</strong>
          <div>
            <button disabled={busy} onClick={() => edit(undefined)}>
              Discard
            </button>{' '}
            <button className="apply" disabled={busy} onClick={() => void submit(policy, true)}>
              <Save size={15} /> Save settings
            </button>
          </div>
        </header>
      )}
      {tab === 'Settings' && (
        <>
          <section>
            <header>
              <h2>Collection controls</h2>
              <button onClick={() => open('Channels')}>
                Manage channels <ArrowRight size={15} />
              </button>
            </header>
            <div className="ps-switches">
              {groups.map(({ name, icon: Icon, items }) => (
                <div key={name}>
                  <h3>
                    <Icon size={17} />
                    {name}
                  </h3>
                  {items.map(([k, title, detail]) => (
                    <label key={k}>
                      <span>
                        {title}
                        <small>{detail}</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={policy[k]}
                        disabled={d.held && ['enabled', 'autoExpand', 'wallets'].includes(k)}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          if (
                            k === 'enabled' &&
                            enabled &&
                            !policy.rules.some((r) => r.surface === 'guest') &&
                            policy.mode !== 'off'
                          ) {
                            change({
                              enabled,
                              rules: [
                                ...policy.rules,
                                { surface: 'guest', outlet: '*', methods: ['transfer'] },
                              ],
                            });
                          } else change({ [k]: enabled });
                        }}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
            <p className="ps-note">
              With transfers on and no guest rules, enabling collections sets the Order Portal to
              bank transfer only. Review staff and desktop channels separately.
            </p>
          </section>
          <section>
            <PanelTitle icon={ReceiptText}>Guest Check and Sales Receipt</PanelTitle>
            <div className="collection-fields">
              <label>
                Printed code
                <select
                  value={policy.code ?? 'barcode'}
                  onChange={(e) => change({ code: e.target.value })}
                >
                  <option value="barcode">Barcode (Code 128) · Default</option>
                  <option value="qr">QR code</option>
                  <option value="off">Off</option>
                </select>
              </label>
            </div>
            <p>
              Scan either slip at the till to view the order and review any balance due. Scanning
              never records a payment.
            </p>
          </section>
          <section>
            <PanelTitle icon={ArrowDownUp}>New transfer instructions</PanelTitle>
            <nav className="ps-modes" aria-label="Transfer mode">
              {(
                [
                  ['pool', 'Account Pool', Landmark, 'Reuse verified hotel accounts'],
                  ['instant', 'Instant Account', Zap, 'Issue an account per request'],
                  ['off', 'Off', CircleOff, 'Stop new instructions'],
                ] as const
              ).map(([mode, name, Icon, hint]) => (
                <button
                  key={mode}
                  aria-label={name}
                  aria-pressed={policy.mode === mode}
                  onClick={() => change({ mode })}
                >
                  <Icon size={19} />
                  <span>
                    {name}
                    <small>{hint}</small>
                  </span>
                </button>
              ))}
            </nav>
            <p>
              Existing instructions keep their expiry. An empty pool never switches to instant
              charges.
            </p>
            <div className="collection-fields">
              <label>
                Preferred bank
                <select
                  value={policy.provider}
                  onChange={(e) => change({ provider: e.target.value })}
                >
                  <option value="titan-paystack">Paystack-Titan</option>
                  <option value="wema-bank">Wema Bank</option>
                </select>
              </label>
              {numeric(['validity', 'largeExcessPercent'])}
            </div>
            <p>
              Review all short and excess payments. Larger overpayments are flagged for priority
              review.
            </p>
          </section>
          <section>
            <PanelTitle icon={Landmark}>Pool capacity & reuse</PanelTitle>
            <div className="collection-fields">
              {numeric(['target', 'limit', 'batch', 'low', 'critical'])}
            </div>
            <h3>Payment window overrides</h3>
            <p>
              Choose a service and outlet. Specific rules take priority over the default window.
              Existing instructions keep their expiry.
            </p>
            {(policy.windows ?? []).map((w, i) => (
              <div className="collection-fields" key={i}>
                <label>
                  Outlet
                  <select
                    value={w.outlet}
                    onChange={(e) =>
                      change({
                        windows: policy.windows.map((a, j) =>
                          j === i ? { ...a, outlet: e.target.value } : a,
                        ),
                      })
                    }
                  >
                    <option value="*">All outlets</option>
                    {d.outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Service
                  <select
                    value={w.type}
                    onChange={(e) =>
                      change({
                        windows: policy.windows.map((a, j) =>
                          j === i ? { ...a, type: e.target.value } : a,
                        ),
                      })
                    }
                  >
                    {['any', 'guest', 'room', 'table', 'pickup', 'breakfast'].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Minutes
                  <input
                    type="number"
                    min={15}
                    max={480}
                    value={w.minutes}
                    onChange={(e) =>
                      change({
                        windows: policy.windows.map((a, j) =>
                          j === i ? { ...a, minutes: Number(e.target.value) } : a,
                        ),
                      })
                    }
                  />
                </label>
                <button
                  onClick={() => change({ windows: policy.windows.filter((_, j) => j !== i) })}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                change({
                  windows: [
                    ...(policy.windows ?? []),
                    { outlet: '*', type: 'any', minutes: policy.validity },
                  ],
                })
              }
            >
              <Plus size={15} />
              Add override
            </button>
            <h3>Reuse safeguards</h3>
            <div className="collection-fields">{numeric(['paid', 'unpaid', 'same'])}</div>
          </section>
          <section>
            <PanelTitle icon={Webhook}>Paystack Dashboard endpoints</PanelTitle>
            <p>
              Verify both endpoints in test mode before live use. Approval timeouts can accept
              credits. Only verified payments post to orders.
            </p>
            <Endpoint title="Payment webhook" url={callback + '/webhook'} />
            <Endpoint title="Inbound approval · Paystack-Titan only" url={callback + '/approval'} />
          </section>
        </>
      )}
      {tab === 'Channels' && (
        <section>
          <PanelTitle icon={Cable}>Payment availability</PanelTitle>
          <p>
            Classic methods must also be enabled in Payment Providers. Each outlet inherits its
            channel settings until you add an override. Clear all methods to block ordering on that
            channel.
          </p>
          <label className="ps-scope">
            Apply to{' '}
            <select value={outlet} onChange={(e) => scope(e.target.value)}>
              <option value="*">Hotel defaults</option>
              {outlets}
            </select>
          </label>
          {Object.entries({
            guest: 'Order Portal',
            staff: 'Staff Portal',
            desktop: 'Desktop POS',
            mobile: 'Mobile staff',
          }).map(([surface, title]) => {
            const own = policy.rules.find((r) => r.outlet === outlet && r.surface === surface);
            const selected =
              own?.methods ??
              policy.rules.find((r) => r.outlet === '*' && r.surface === surface)?.methods ??
              d.classic;
            const rest = policy.rules.filter((r) => r !== own);
            return (
              <article className="ps-channel" key={surface}>
                <header>
                  <h3>
                    {title}{' '}
                    <span className="ps-state" data-active={!!own}>
                      {own ? 'Custom' : 'Inherited'}
                    </span>
                  </h3>
                  {own && (
                    <button onClick={() => change({ rules: rest })}>Reset to inherited</button>
                  )}
                </header>
                <div className="collection-fields">
                  {Object.entries(methods)
                    .filter(([k]) => surface !== 'guest' || k !== 'terminal')
                    .map(([k, name]) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={selected.includes(k)}
                          disabled={
                            !['terminal', 'ussd', 'transfer'].includes(k) && !d.classic.includes(k)
                          }
                          onChange={(e) =>
                            change({
                              rules: [
                                ...rest,
                                {
                                  surface,
                                  outlet,
                                  methods: e.target.checked
                                    ? [...selected, k]
                                    : selected.filter((m) => m !== k),
                                },
                              ],
                            })
                          }
                        />
                        {name}
                      </label>
                    ))}
                </div>
              </article>
            );
          })}
        </section>
      )}
      {tab === 'Terminals' && (
        <section>
          <PanelTitle icon={CreditCard}>Paystack physical terminals</PanelTitle>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              change({
                terminals: [
                  ...policy.terminals,
                  { outlet: String(f.get('outlet')), terminal: String(f.get('terminal')).trim() },
                ],
              });
              e.currentTarget.reset();
            }}
          >
            <select aria-label="Service outlet" name="outlet" required>
              {outlets}
            </select>
            <input
              name="terminal"
              aria-label="Terminal ID"
              required
              placeholder="TERM_…"
              pattern="TERM_.+"
            />
            <button className="apply">
              <Plus size={15} />
              Map terminal
            </button>
          </form>
          {!policy.terminals.length && (
            <Empty icon={CreditCard} title="No terminals mapped">
              Select an outlet and enter its Paystack terminal ID.
            </Empty>
          )}
          {policy.terminals.map((r, i) => (
            <header key={i}>
              <b>{terminalOutlet(r.outlet)}</b>
              {r.terminal}
              <button
                onClick={() => change({ terminals: policy.terminals.filter((x) => x !== r) })}
              >
                Remove
              </button>
            </header>
          ))}
          <p>
            Enable Paystack POS separately on the Channels tab. A successful push alone never
            settles an order.
          </p>
        </section>
      )}
      {tab === 'Account pool' && (
        <section>
          <PanelTitle icon={Landmark}>Verified hotel accounts</PanelTitle>
          <p>
            Import an existing Paystack dedicated account by ID, or provision one for a verified
            hotel collection customer. Guest accounts must stay separate.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(new FormData(e.currentTarget).get('account')).trim();
              if (confirm('Add this verified hotel collection account?'))
                void submit(
                  value.startsWith('CUS_')
                    ? { type: 'provision', customer: value }
                    : { type: 'import', id: value },
                );
            }}
          >
            <input
              name="account"
              placeholder={d.held ? 'Verified DVA ID' : 'DVA ID or CUS_…'}
              pattern={d.held ? '[0-9]+' : undefined}
              aria-label="Paystack account"
              required
            />
            <button className="apply" disabled={busy}>
              Add account
            </button>
          </form>
          <details>
            <summary>Batch provisioning · {d.reserve.length} outstanding</summary>
            <p>
              Enter verified hotel collection customer codes. The scheduled job provisions up to the
              configured batch size each run when auto expansion is enabled. Review uncertain
              results with Paystack before importing.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const customers = String(new FormData(e.currentTarget).get('codes'))
                  .trim()
                  .split(/[\s,]+/);
                if (confirm('Queue ' + customers.length + ' verified customers?'))
                  void submit({ type: 'queue', customers });
              }}
            >
              <textarea
                aria-label="Customer codes"
                required
                rows={5}
                name="codes"
                placeholder="CUS_… one per line"
              />
              <button className="apply" disabled={busy || d.held}>
                Queue customers
              </button>
            </form>
            {d.reserve.map((r) => (
              <p key={r.customer}>
                {r.customer} · {r.state}
              </p>
            ))}
          </details>
        </section>
      )}
      {['Account pool', 'Guest wallets', 'Activity', 'Exceptions'].includes(tab) && (
        <label className="ps-search">
          <Search size={17} />
          <input
            placeholder="Filter records"
            aria-label="Filter records"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
      )}
      {['Account pool', 'Guest wallets'].includes(tab) && (
        <section>
          <PanelTitle icon={tab === 'Account pool' ? Landmark : Wallet}>{tab}</PanelTitle>
          {tab === 'Guest wallets' && (
            <p>
              Permanent guest accounts are linked to verified members and excluded from recycling.
            </p>
          )}
          {tab === 'Guest wallets' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                if (confirm('Confirm this permanent member assignment?'))
                  void submit({
                    type: 'link',
                    id: fields.get('id'),
                    customer: fields.get('customer'),
                    member: fields.get('member'),
                    consent: true,
                  });
              }}
            >
              <input required name="member" aria-label="Member code" placeholder="Member code" />
              <input
                required
                name="customer"
                aria-label="Paystack customer code"
                placeholder="Paystack customer code"
              />
              <input
                required
                name="id"
                aria-label="Dedicated account ID"
                placeholder="Dedicated account ID"
              />
              <label>
                <input required type="checkbox" />
                Member consent verified
              </label>
              <button className="apply" disabled={!d.policy.wallets || busy}>
                Link account
              </button>
            </form>
          )}
          <div className="ps-table">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Status</th>
                  <th>Order</th>
                  <th>Available after</th>
                  <th>Manage</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => {
                  const active = live(a.id);
                  return (
                    <tr key={a.id}>
                      <td>
                        {a.name}
                        {a.memberId && (
                          <b>
                            {' '}
                            ·{' '}
                            {money(
                              d.balances.find((b) => b.memberId === a.memberId)?._sum.amount ?? 0,
                            )}
                          </b>
                        )}
                        <br />
                        {a.number} · {a.bank}
                      </td>
                      <td>
                        {a.status !== 'active'
                          ? a.status
                          : active
                            ? 'Assigned'
                            : Date.parse(a.availableAt) > Date.now()
                              ? 'Cooling down'
                              : 'Available'}
                      </td>
                      <td>{active ? order(active.orderId) : '—'}</td>
                      <td>{active ? 'After closure' : date(a.availableAt)}</td>
                      <td>
                        {['active', 'suspended', ...(a.memberId ? [] : ['reserve'])]
                          .filter(
                            (s) => s !== a.status && !['retired', 'retiring'].includes(a.status),
                          )
                          .map((s) => (
                            <button
                              key={s}
                              disabled={!!active || busy}
                              onClick={() => {
                                const note = prompt('Reason for changing account status');
                                if (note)
                                  void submit({ type: 'account', state: s, id: a.id, note });
                              }}
                            >
                              {s === 'active' ? 'Release' : s === 'reserve' ? 'Reserve' : 'Suspend'}
                            </button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!accounts.length && <Empty title="No accounts to display" />}
        </section>
      )}
      {tab === 'Activity' && (
        <section>
          <PanelTitle icon={Activity}>Latest 100 allocations</PanelTitle>
          <div className="ps-table">
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Reference</th>
                  <th>Account</th>
                  <th>Amount</th>
                  <th>Expires</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {history.map((a) => (
                  <tr key={a.ref}>
                    <td>{order(a.orderId)}</td>
                    <td>{a.ref}</td>
                    <td>{d.accounts.find((c) => c.id === a.accountId)?.number ?? a.mode}</td>
                    <td>{money(a.amount)}</td>
                    <td>{date(a.expires)}</td>
                    <td>{a.state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!history.length && <Empty title="No allocations to display" />}
        </section>
      )}
      {tab === 'Reconciliation' && (
        <section>
          <PanelTitle icon={ListChecks}>Settlement matching</PanelTitle>
          <p>
            Compare the last seven days of successful Paystack payouts against captured hotel
            payments.
          </p>
          <button
            className="apply"
            disabled={busy || !d.configured}
            onClick={() => void submit({ type: 'settlements' })}
          >
            Match settlements
          </button>
          {d.settlement && (
            <p>
              {date(d.settlement.createdAt)} ·{' '}
              {d.settlement.action.endsWith('failed')
                ? 'Match failed'
                : d.settlement.after?.matched +
                  ' matched · ' +
                  d.settlement.after?.conflicts +
                  ' conflicts'}
            </p>
          )}
          <PanelTitle icon={ShieldCheck}>Verified credits · all time</PanelTitle>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit({ type: 'verify', ref: new FormData(e.currentTarget).get('ref') });
            }}
          >
            <input
              required
              name="ref"
              aria-label="Paystack reference"
              placeholder="Paystack reference"
            />
            <button className="apply" disabled={busy}>
              Verify credit
            </button>
          </form>
          <div className="ps-table">
            <table>
              <thead>
                <tr>
                  <th>State</th>
                  <th>Channel</th>
                  <th>Count</th>
                  <th>Gross</th>
                  <th>Reported fees</th>
                </tr>
              </thead>
              <tbody>
                {d.totals.map((r) => (
                  <tr key={r.state + r.channel}>
                    <td>{r.state}</td>
                    <td>{r.channel}</td>
                    <td>{r._count}</td>
                    <td>{money(r._sum.amount)}</td>
                    <td>{r._sum.fee === null ? '—' : money(r._sum.fee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!d.totals.length && <Empty title="No verified credits yet" />}
        </section>
      )}
      {['Exceptions', 'Reconciliation'].includes(tab) && (
        <section>
          <PanelTitle icon={ReceiptText}>
            {tab === 'Exceptions' ? 'Unallocated credits' : 'Latest 150 credits'}
          </PanelTitle>
          {credits.map((c) => (
            <article key={c.id}>
              <header>
                <strong>
                  {money(c.amount)} · {c.state}
                </strong>
                <span>{date(c.paidAt)}</span>
              </header>
              {c.channel} · {c.ref} · {order(c.orderId)}
              <p role={c.reason.startsWith('Large excess') ? 'alert' : undefined}>{c.reason}</p>
              {c.expected && (
                <p>
                  Order {order(c.expected.orderId)} · Expected {money(c.expected.amount)} ·{' '}
                  {c.amount >= c.expected.amount ? 'Excess' : 'Shortfall'}{' '}
                  {money(Math.abs(c.amount - c.expected.amount))}
                </p>
              )}
              {c.state === 'review' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const type = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
                    if (!confirm('Confirm ' + type + ' for ' + money(c.amount) + '?')) return;
                    void submit({
                      type: type === 'refund' ? 'refund' : 'review',
                      approve: type === 'approve',
                      note: f.get('note'),
                      order: f.get('order'),
                      id: c.id,
                    });
                  }}
                >
                  <input
                    name="order"
                    defaultValue={c.proposedOrder ? order(c.proposedOrder) : ''}
                    aria-label="Full order ID"
                    placeholder="Full order ID"
                  />
                  <input
                    required
                    minLength={5}
                    name="note"
                    aria-label="Review reason"
                    placeholder="Review reason"
                  />
                  <button disabled={busy} value="propose">
                    Propose match
                  </button>
                  {c.proposedOrder && (
                    <button disabled={busy} value="approve">
                      Approve match
                    </button>
                  )}
                  <button disabled={busy} value="refund">
                    Propose refund
                  </button>
                </form>
              )}
            </article>
          ))}
          {!credits.length && (
            <Empty
              title={
                search
                  ? 'No matching credits'
                  : tab === 'Exceptions'
                    ? 'No unallocated payments need review.'
                    : 'No recent credits'
              }
            />
          )}
        </section>
      )}
    </div>
  );
}
