import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Landmark, ShieldCheck, TriangleAlert, ArrowDownUp } from 'lucide-react';
import { ownerApi } from '../api.js';
import { useSettingsGuard } from './settings-studio.js';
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
type Snapshot = {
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
const tabs = [
  'Settings',
  'Channels',
  'Account pool',
  'Terminals',
  'Activity',
  'Exceptions',
  'Reconciliation',
  'Guest wallets',
];
export function Collections({ propertyId: p }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + p + '/collections';
  const [tab, show] = useState(tabs[0]),
    [draft, edit] = useState<Policy>(),
    [busy, lock] = useState(false),
    [notice, tell] = useState(''),
    [outlet, scope] = useState('*'),
    [search, find] = useState('');
  useSettingsGuard(!!draft, busy);
  const q = useQuery({
    queryKey: ['collections', p],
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
    try {
      await ownerApi(path + (save ? '/settings' : '/action'), {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (save) edit(undefined);
      await q.refetch();
      tell(save ? 'Payment settings saved.' : 'Request processed. Check the updated status.');
    } catch (e) {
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
  return (
    <div className="collections-page">
      <header>
        <div>
          <small>PAYMENTS / PAYSTACK</small>
          <h1>Collections & reconciliation</h1>
          <p>
            {d.configured
              ? 'Gateway key stored'
              : 'Add your key in Payment Providers before enabling collections.'}{' '}
            · {d.policy.enabled ? 'Live settings enabled' : 'Automated collections off'}
          </p>
        </div>
        <button onClick={() => void q.refetch()}>
          <RefreshCw size={16} /> Refresh
        </button>
      </header>
      <div className="collection-stats">
        <article>
          <Landmark /> Pool size{' '}
          <b>
            {pool.length} / {policy.target}
          </b>
        </article>
        <article>
          <ShieldCheck /> Available <b>{ready}</b>
        </article>
        <article>
          <ArrowDownUp /> Open requests <b>{d.allocations.length}</b>
        </article>
        <article>
          <TriangleAlert /> For review · {d.exceptions.length}
          <b>{money(d.exceptions.reduce((s, r) => s + r.amount, 0))}</b>
        </article>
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
      <nav aria-label="Paystack workspace">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              show(t);
              find('');
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {notice && <p role="status">{notice}</p>}
      {draft && (
        <header>
          <strong>Unsaved changes</strong>
          <div>
            <button disabled={busy} onClick={() => edit(undefined)}>
              Discard
            </button>{' '}
            <button className="apply" disabled={busy} onClick={() => void submit(policy, true)}>
              Save settings
            </button>
          </div>
        </header>
      )}
      {tab === 'Settings' && (
        <>
          <section>
            <h2>Collection controls</h2>
            <div className="collection-fields">
              {(
                [
                  ['enabled', 'Enable direct collections and channel rules'],
                  ['rulesOnly', 'Enforce channel rules even when direct collections are off'],
                  ['autoAssign', 'Assign pool accounts at placement, including manual POS'],
                  ['printSender', 'Show sender bank and masked account on receipts'],
                  ['printReference', 'Show Paystack transfer reference on receipts'],
                  ['print', 'Print active transfers on Guest Checks'],
                  ['settlements', 'Match Paystack settlements every six hours'],
                  ['autoExpand', 'Automatically activate verified reserves'],
                  ['wallets', 'Allow registered guest deposits'],
                ] as const
              ).map(([k, title]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={policy[k]}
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
                  {title}
                </label>
              ))}
            </div>
            <p>
              Enabling direct collections for the first time sets the Order Portal to bank transfer
              only if no guest rules exist. Review Channels before saving. Staff Portal and Desktop
              POS have separate switches.
            </p>
            <p>
              Automatic assignment requires Direct transfer on the originating channel. All short
              and excess payments require review. The large excess threshold marks higher amounts
              for priority review.
            </p>
            <h3>New transfer instructions</h3>
            <nav>
              {[
                ['pool', 'Account Pool'],
                ['instant', 'Instant Account'],
                ['off', 'Off'],
              ].map(([mode, name]) => (
                <button
                  key={mode}
                  aria-pressed={policy.mode === mode}
                  onClick={() => change({ mode })}
                >
                  {name}
                </button>
              ))}
            </nav>
            <p>
              Existing instructions retain their original expiry. A depleted pool never switches to
              instant charges.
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
              <label>
                Guest Check lookup
                <select value={policy.code} onChange={(e) => change({ code: e.target.value })}>
                  <option value="barcode">Code 128</option>
                  <option value="qr">QR code</option>
                  <option value="off">Off</option>
                </select>
              </label>
              {Object.entries(numbers).map(([k, title]) => (
                <label key={k}>
                  {title}
                  <input
                    type="number"
                    min="1"
                    value={policy[k as keyof typeof numbers]}
                    onChange={(e) => change({ [k]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
          </section>
          <section>
            <h2>Paystack Dashboard endpoints</h2>
            <p>Payment webhook</p>
            <code>{callback}/webhook</code>
            <p>Inbound approval · Paystack-Titan only</p>
            <code>{callback}/approval</code>
            <p>
              Verify both endpoints in test mode before live use. Approval timeouts can accept
              credits. Only verified payments post to orders.
            </p>
          </section>
        </>
      )}
      {tab === 'Channels' && (
        <section>
          <h2>Payment availability</h2>
          <p>
            Classic methods must also be enabled in Payment Providers. Each outlet inherits its
            channel settings until you add an override. Clear all methods to block ordering on that
            channel.
          </p>
          <label>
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
              <article key={surface}>
                <header>
                  <h3>
                    {title} · {own ? 'Custom' : 'Inherited'}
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
          <h2>Paystack physical terminals</h2>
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
            <button>Map terminal</button>
          </form>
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
          <h2>Verified hotel accounts</h2>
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
              placeholder="DVA ID or CUS_…"
              aria-label="Paystack account"
              required
            />
            <button disabled={busy}>Add account</button>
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
              <textarea required rows={5} name="codes" placeholder="CUS_… one per line" />
              <button disabled={busy}>Queue customers</button>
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
        <input
          placeholder="Filter records"
          aria-label="Filter records"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      )}
      {['Account pool', 'Guest wallets'].includes(tab) && (
        <section>
          <h2>{tab}</h2>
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
              <input required name="member" placeholder="Member code" />
              <input required name="customer" placeholder="Paystack customer code" />
              <input required name="id" placeholder="Dedicated account ID" />
              <label>
                <input required type="checkbox" />
                Member consent verified
              </label>
              <button disabled={!d.policy.wallets || busy}>Link account</button>
            </form>
          )}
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
              {d.accounts
                .filter((a) => !!a.memberId === (tab === 'Guest wallets') && filtered(a))
                .map((a) => {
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
                          .filter((s) => s !== a.status)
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
        </section>
      )}
      {tab === 'Activity' && (
        <section>
          <h2>Latest 100 allocations</h2>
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
              {d.history
                .filter((a) => filtered({ ...a, number: order(a.orderId) }))
                .map((a) => (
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
        </section>
      )}
      {tab === 'Reconciliation' && (
        <section>
          <h2>Settlement matching</h2>
          <p>
            Compare the last seven days of successful Paystack payouts against captured hotel
            payments.
          </p>
          <button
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
          <h2>Verified credits · all time</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit({ type: 'verify', ref: new FormData(e.currentTarget).get('ref') });
            }}
          >
            <input required name="ref" placeholder="Paystack reference" />
            <button disabled={busy}>Verify credit</button>
          </form>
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
        </section>
      )}
      {['Exceptions', 'Reconciliation'].includes(tab) && (
        <section>
          <h2>{tab === 'Exceptions' ? 'Unallocated credits' : 'Latest 150 credits'}</h2>
          {(tab === 'Exceptions' ? d.exceptions : d.credits).filter(filtered).map((c) => (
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
                    placeholder="Full order ID"
                  />
                  <input required minLength={4} name="note" placeholder="Review reason" />
                  <button disabled={busy} value="propose">
                    Propose match
                  </button>
                  {c.proposedOrder && (
                    <button disabled={busy} value="approve">
                      Approve match
                    </button>
                  )}
                  <button disabled={busy} value="refund">
                    Request refund
                  </button>
                </form>
              )}
            </article>
          ))}
          {tab === 'Exceptions' && !d.exceptions.length && (
            <p>No unallocated payments need review.</p>
          )}
        </section>
      )}
    </div>
  );
}
