import { ReasonField } from './reason-field.js';
import { reportPrintDates } from '../../../apps/api/src/reports/print-dates.js';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookUser, Eye, Printer, X } from 'lucide-react';
import './owner-orders.css';
import { ExecutiveReport, executivePages, type ExecutivePage } from './executive-report.js';
type Props = {
  propertyId: string;
  operator: string;
  admin?: boolean;
  reporting?: boolean;
  registerPage?: boolean;
  page?: string;
  startOrder?: ReactNode;
  navigatePage?: (page: ExecutivePage) => void;
  request: <T>(url: string, options?: RequestInit) => Promise<T>;
  save?: (lines: string[]) => Promise<string>;
};
type Person = { id: string; name: string; employeeNumber?: string };
export type Entry = {
  inReportScope?: boolean;
  beneficiaryId: string;
  name: string;
  creatorName: string;
  outlet: string;
  destination: string;
  purpose: string;
  occasion: string;
  guests: number;
  lines: { name: string; options?: string[]; qty: number; amount: number }[];
  charges: { service: number; vat: number };
  id: string;
  number?: string;
  dailyNumber?: string;
  status?: string;
  state: string;
  revision: number;
  created: string;
  placedAt?: string;
  paidAt?: string | null;
  clockState?: string;
  postedAt?: string | null;
  amount: number;
  actions: string[];
  reassignTo?: string[];
  mine: boolean;
  own: boolean;
  history: {
    at: string;
    name: string;
    action: string;
    authority?: string;
    batchId?: string;
    reason?: string;
    fromName?: string;
    toName?: string;
  }[];
  reminder: string;
  attention: boolean;
  opening?: boolean;
  closing?: boolean;
  addition?: boolean;
};
type Data = {
  canReport?: boolean;
  canSubmit?: boolean;
  canBenefit?: boolean;
  canOpen?: boolean;
  today: string;
  zone: string;
  hotel: string;
  actor: string;
  methods: string[];
  canConvert?: boolean;
  people: Person[];
  admin: boolean;
  entries: Entry[];
  allowances?: { id: string; ceiling: number | null; used: number }[];
  config?: { perOrder: number; daily: number; revision: number; directors: string[] };
  accounts?: (Person & { state: 'Enabled' | 'Disabled' | 'Available' })[];
};
function orderReport(data: Data) {
  if (!Array.isArray(data?.entries)) throw new Error('Invalid executive order report');
  return data;
}

const pay: Record<string, string> = {
  manual_pos: 'POS',
  manual_transfer: 'Bank transfer',
  cash_on_delivery: 'Cash',
};
const labels: Record<string, string> = {
  confirm: 'Confirm hotel coverage',
  personal: 'Pay personally',
  release: 'Urgent release',
  correct: 'Request correction',
  reject: 'Reject',
  reassign: 'Move beneficiary',
  cover: 'Approve coverage',
  waste: 'Record waste',
  stop: 'Confirm kitchen stopped',
};
const money = (v: number) => '₦' + (v / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
const person = (p: Person) => p.name + ' · ' + (p.employeeNumber || p.id.slice(-6));
const url = (p: Props) =>
  '/api/v1/' + (p.admin ? 'superadmin' : 'staff') + '/owner-orders/' + p.propertyId;
const times = (r: Entry, stamp: (s: string) => string) =>
  r.placedAt
    ? 'Order time · ' +
      stamp(r.placedAt) +
      ' · Paid time · ' +
      (r.paidAt
        ? (r.clockState === 'Partial' ? 'Partial · ' : '') + stamp(r.paidAt)
        : r.postedAt
          ? 'Room posting'
          : r.clockState === 'Paid'
            ? 'Unavailable'
            : (r.clockState ?? 'Unavailable'))
    : 'Request time · ' + stamp(r.created);

const ref = (r: Entry) => r.number || 'Request ' + r.id.slice(-8);
const note = (e: unknown) =>
  e instanceof Error ? e.message : 'Could not save. Refresh and check the request.';
function RegisterPage({ children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <div className="oo-panel oo-page">
      <section>{children}</section>
    </div>
  );
}
function WindowBox({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return createPortal(
    <dialog
      className="oo-panel"
      ref={box}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <strong>{title}</strong>
        <button type="button" onClick={close} aria-label="Close Executive Orders">
          <X size={18} />
        </button>
      </header>
      <section>{children}</section>
    </dialog>,
    document.body,
  );
}
function usePost(p: Props, success: () => void) {
  const client = useQueryClient(),
    [error, set] = useState(''),
    [busy, wait] = useState(false);
  return {
    busy,
    error,
    post: async (data: object) => {
      if (busy) return;
      wait(true);
      set('');
      try {
        await p.request(url(p), { method: 'POST', body: JSON.stringify(data) });
        await client.invalidateQueries({ queryKey: ['owner-orders', p.propertyId] });
        success();
      } catch (e) {
        set(note(e));
      } finally {
        wait(false);
      }
    },
  };
}
export function OwnerRequest(
  p: Props & {
    expected: number;
    guestOrder?: string;
    financialRevision?: number;
    orderLabel?: string;
    draft?: unknown;
    done: () => void;
  },
) {
  const client = useQueryClient();
  const [id, open] = useState(''),
    [who, choose] = useState(''),
    [purpose, set] = useState('Personal meal');
  const { busy, error, post } = usePost(p, () => {
    open('');
    if (p.guestOrder) {
      for (const name of [
        'manual-bills',
        'cashier-till',
        'personal-orders',
        'balance-manual',
        'balance-cash',
        'payment-method',
        'pos-summary',
      ])
        void client.invalidateQueries({ queryKey: [name] });
    }
    p.done();
  });
  const data = useQuery({
    queryKey: ['owner-orders', p.propertyId, p.operator, 'request'],
    queryFn: () => p.request<Data>(url(p) + '?view=inbox').then(orderReport),
    enabled: !!id,
    gcTime: 0,
    retry: false,
  });
  const converting = !!p.guestOrder,
    corrections = data.data?.entries.filter(
      (r) => r.own && r.state === 'correction' && r.beneficiaryId === who,
    );
  return (
    <>
      <button
        type="button"
        className="oo-start"
        onClick={() => {
          choose('');
          open(crypto.randomUUID());
        }}
      >
        {converting ? 'Convert to Executive order' : 'Executive order'}
      </button>
      {id && (
        <WindowBox title={'Executive order · ' + money(p.expected)} close={() => !busy && open('')}>
          {data.isError ? (
            <p role="alert">Connect to the hotel to load eligible accounts.</p>
          ) : !data.data ? (
            'Loading accounts…'
          ) : !data.data.people.length ? (
            'No eligible account is available. Ask a super admin to check Executive accounts.'
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void post({
                  id,
                  beneficiary: who,
                  purpose,
                  occasion: f.get('occasion') || '',
                  guests: Number(f.get('guests') || 1),
                  expected: p.expected,
                  ...(converting
                    ? {
                        action: 'convert',
                        guestOrder: p.guestOrder,
                        financialRevision: p.financialRevision,
                        reason: f.get('reason'),
                      }
                    : {
                        action: 'request',
                        draft: p.draft,
                        replaces: f.get('replaces') || undefined,
                      }),
                });
              }}
            >
              {p.orderLabel && <strong>{p.orderLabel}</strong>}
              <p>
                Hotel-covered orders carry no customer VAT. Personal payments use the original VAT.
              </p>
              <p>
                {converting
                  ? data.data.admin
                    ? 'You are authorizing this conversion as super admin. The order stays in service and guest collection pauses. Confirm coverage under To review. No payment will be recorded.'
                    : 'The same order stays in service. This uses the hotel’s exception allowance and pauses guest collection until the named person reviews it. No payment will be recorded.'
                  : 'The kitchen will wait for confirmation. This request does not collect payment.'}
              </p>
              <label>
                Owner or director
                <select value={who} onChange={(e) => choose(e.target.value)} required>
                  <option value="">Select a named account</option>
                  {data.data.people.map((u) => (
                    <option key={u.id} value={u.id}>
                      {person(u)}
                      {u.id === data.data?.actor ? ' (you)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Purpose
                <select value={purpose} onChange={(e) => set(e.target.value)}>
                  <option>Personal meal</option>
                  <option>Business hospitality</option>
                </select>
              </label>
              {purpose === 'Business hospitality' && (
                <>
                  <label>
                    Occasion
                    <input name="occasion" required minLength={3} maxLength={160} />
                  </label>
                  <label>
                    Guests
                    <input
                      type="number"
                      name="guests"
                      min={1}
                      max={500}
                      defaultValue="1"
                      required
                    />
                  </label>
                </>
              )}
              {!converting && !!corrections?.length && (
                <label>
                  Replace a returned request
                  <select name="replaces">
                    <option value="">New request</option>
                    {corrections.map((r) => (
                      <option key={r.id} value={r.id}>
                        {ref(r)} · {r.destination} · {money(r.amount)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {converting && (
                <label>
                  Reason for conversion
                  <ReasonField
                    category="order"
                    name="reason"
                    required
                    minLength={3}
                    maxLength={400}
                  />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button className="oo-green" disabled={busy}>
                {converting ? 'Confirm conversion' : 'Send for confirmation'}
              </button>
            </form>
          )}
        </WindowBox>
      )}
    </>
  );
}
function ConversionLookup({ p, done, initial }: { p: Props; done: () => void; initial?: string }) {
  const [number, setNumber] = useState(initial ?? '');
  const [query, setQuery] = useState(initial ?? '');
  const lookup = useQuery({
    queryKey: ['convertible-order', p.propertyId, p.operator, query],
    enabled: !!query,
    retry: false,
    gcTime: 0,
    queryFn: () =>
      p.request<{
        id: string;
        number: string;
        dailyNumber?: string;
        financialRevision: number;
        location: string;
        outlet: string;
        totalMinor: number;
        items: string[];
      }>(url(p) + '/convertible?number=' + encodeURIComponent(query)),
  });
  const order = lookup.data;
  return (
    <details open={initial ? true : undefined}>
      <summary>Convert a placed order</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query === number.trim()) void lookup.refetch();
          else setQuery(number.trim());
        }}
      >
        <label>
          Full order ID
          <input
            required
            maxLength={80}
            value={number}
            placeholder="Enter the full ID printed above the Record ID"
            onChange={(e) => {
              setNumber(e.target.value);
              setQuery('');
            }}
          />
        </label>
        <button disabled={!number.trim() || lookup.isFetching}>Find order</button>
      </form>
      {lookup.isError ? (
        <p role="alert">{note(lookup.error)}</p>
      ) : (
        order &&
        query &&
        !lookup.isFetching && (
          <div>
            <strong>
              {order.number} · {order.location} · {order.outlet} · {money(order.totalMinor)}
            </strong>
            {order.dailyNumber && <div>Record ID: {order.dailyNumber}</div>}
            <p>{order.items.join(' · ')}</p>
            <OwnerRequest
              {...p}
              key={order.id}
              guestOrder={order.id}
              financialRevision={order.financialRevision}
              orderLabel={order.number + ' · ' + order.location + ' · ' + order.outlet}
              expected={order.totalMinor}
              done={() => {
                setQuery('');
                setNumber('');
                done();
              }}
            />
          </div>
        )
      )}
    </details>
  );
}
function Accounts({ data, p, done }: { data: Data; p: Props; done: () => void }) {
  const [chosen, pick] = useState(''),
    [change, setChange] = useState<{ id: string; operation: string }>();
  const { busy, error, post } = usePost(p, done);
  const accounts = data.accounts ?? [];
  const available = accounts.filter((x) => x.state === 'Available');
  const members = accounts.filter((x) => x.state !== 'Available');
  const [query, search] = useState('');
  const [state, filter] = useState('');
  const [page, go] = useState(0);
  const [editing, edit] = useState('');
  const [descending, reverse] = useState(false);
  const balances = new Map(data.allowances?.map((b) => [b.id, b]));
  const visible = members
    .filter(
      (u) =>
        (!state || u.state === state) &&
        person(u).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => (descending ? -1 : 1) * person(a).localeCompare(person(b)));
  const pages = Math.max(1, Math.ceil(visible.length / 10));
  const current = Math.min(page, pages - 1);
  const selected = members.find((u) => u.id === editing);
  const limit = balances.get(editing)?.ceiling;
  const editor = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (selected && !editor.current?.open) editor.current?.showModal();
  }, [selected]);
  const target = accounts.find((x) => x.id === change?.id);
  return (
    <div>
      <h3>Executive accounts</h3>
      <p>
        Choose who can receive executive orders. Disabling or removing someone preserves their
        sign-in, prior orders and history. Re-enable or move any pending orders before closing them.
      </p>
      <div className="oo-row">
        <select aria-label="Add beneficiary" value={chosen} onChange={(e) => pick(e.target.value)}>
          <option value="">Choose an active staff account</option>
          {available.map((u) => (
            <option key={u.id} value={u.id}>
              {person(u)}
            </option>
          ))}
        </select>
        <button
          disabled={!chosen || busy}
          className="oo-green"
          onClick={() => setChange({ id: chosen, operation: 'add' })}
        >
          Add beneficiary
        </button>
      </div>
      {target && change && (
        <form
          key={target.id + change.operation}
          className="oo-confirm"
          onSubmit={(e) => {
            e.preventDefault();
            void post({
              action: 'account',
              revision: data.config!.revision,
              user: target.id,
              operation: change.operation,
              reason: new FormData(e.currentTarget).get('reason'),
            });
          }}
        >
          <strong>
            Confirm {change.operation} · {person(target)}
          </strong>
          <label>
            Reason for change
            <ReasonField
              category="order"
              name="reason"
              required
              minLength={3}
              maxLength={400}
              autoFocus
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="oo-row">
            <button disabled={busy} className="oo-green">
              Confirm {change.operation}
            </button>
            <button type="button" disabled={busy} onClick={() => setChange(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="oo-directory">
        <div className="oo-row">
          <input
            type="search"
            placeholder="Search name or staff ID"
            aria-label="Search beneficiaries"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              go(0);
            }}
          />
          <select
            aria-label="Beneficiary status"
            value={state}
            onChange={(e) => {
              filter(e.target.value);
              go(0);
            }}
          >
            <option value="">All statuses</option>
            {['Enabled', 'Disabled'].map((v) => (
              <option key={v} value={v}>
                {v} ({members.filter((u) => u.state === v).length})
              </option>
            ))}
          </select>
          <span role="status">
            {visible.length} of {members.length} beneficiaries
          </span>
        </div>
        <div className="oo-directory-scroll">
          <table aria-label="Executive beneficiaries">
            <thead>
              <tr>
                <th scope="col" aria-sort={descending ? 'descending' : 'ascending'}>
                  <button
                    onClick={() => {
                      reverse(!descending);
                      go(0);
                    }}
                  >
                    Beneficiary {descending ? '↓' : '↑'}
                  </button>
                </th>
                {['Status', 'Monthly cap', 'Used', 'Remaining', 'Actions'].map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.slice(current * 10, current * 10 + 10).map((u) => {
                const b = balances.get(u.id),
                  cap = b?.ceiling,
                  used = b?.used ?? 0;
                return (
                  <tr key={u.id}>
                    <th scope="row">
                      {u.name}
                      <small>{u.employeeNumber || u.id.slice(-6)}</small>
                    </th>
                    <td data-label="Status">
                      <span data-state={u.state}>{u.state}</span>
                    </td>
                    <td data-label="Monthly cap">{cap == null ? 'Unlimited' : money(cap)}</td>
                    <td data-label="Used">{money(used)}</td>
                    <td data-label="Remaining">
                      {cap == null ? 'Unlimited' : money(Math.max(0, cap - used))}
                    </td>
                    <td>
                      <div className="oo-row">
                        <button
                          disabled={busy}
                          className="oo-green"
                          onClick={() => {
                            setChange(undefined);
                            edit(u.id);
                          }}
                        >
                          Edit cap
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            setChange({
                              id: u.id,
                              operation: u.state === 'Enabled' ? 'disable' : 'enable',
                            })
                          }
                        >
                          {u.state === 'Enabled' ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => setChange({ id: u.id, operation: 'remove' })}
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!visible.length && (
                <tr>
                  <td colSpan={6}>
                    {members.length ? 'No matching beneficiaries.' : 'No beneficiaries added yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="oo-row">
            <button disabled={!current} onClick={() => go(current - 1)}>
              Previous
            </button>
            Page {current + 1} of {pages}
            <button disabled={current + 1 >= pages} onClick={() => go(current + 1)}>
              Next
            </button>
          </div>
        )}
        {selected && (
          <dialog
            ref={editor}
            aria-labelledby="cap-title"
            className="oo-panel oo-cap"
            onClose={() => edit('')}
            onCancel={(e) => {
              if (busy) e.preventDefault();
            }}
          >
            <header id="cap-title">Monthly cap · {person(selected)}</header>
            <form
              className="oo-confirm"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void post({
                  action: 'monthlyCap',
                  user: selected.id,
                  revision: data.config!.revision,
                  limit:
                    f.get('mode') === 'limited' ? Math.round(Number(f.get('limit')) * 100) : null,
                  reason: f.get('reason'),
                });
              }}
            >
              <p>
                Hotel calendar month of request. Pending orders reserve funds. Zero blocks new
                orders. Lowering a cap keeps earlier orders.
              </p>
              <label>
                Allowance
                <select
                  name="mode"
                  defaultValue={limit == null ? 'unlimited' : 'limited'}
                  onChange={(e) => {
                    const field = e.currentTarget.form!.elements.namedItem(
                      'limit',
                    ) as HTMLInputElement;
                    field.disabled = e.currentTarget.value !== 'limited';
                  }}
                >
                  <option value="unlimited">Unlimited</option>
                  <option value="limited">Limited</option>
                </select>
              </label>
              <label>
                Monthly amount (₦)
                <input
                  type="number"
                  name="limit"
                  min="0"
                  step="0.01"
                  max="21474836.47"
                  disabled={limit == null}
                  defaultValue={limit == null ? '' : limit / 100}
                  required
                />
              </label>
              <label>
                Reason
                <input name="reason" required minLength={3} maxLength={400} />
              </label>
              {error && <p role="alert">{error}</p>}
              <div className="oo-row">
                <button disabled={busy} className="oo-green">
                  Save monthly cap
                </button>
                <button disabled={busy} type="button" onClick={() => editor.current?.close()}>
                  Cancel
                </button>
              </div>
            </form>
          </dialog>
        )}
      </div>
    </div>
  );
}
function Statistics({ rows }: { rows: Entry[] }) {
  const current = rows.filter((r) => r.addition);
  const pending = ['requested', 'released', 'correction', 'disputed'];
  const groups: [string, Entry[]][] = [
    ['Requests', current],
    ['Awaiting action', current.filter((r) => pending.includes(r.state))],
    ['Approved & covered', current.filter((r) => ['covered', 'approved'].includes(r.state))],
    ['Personal payment', current.filter((r) => r.state === 'personal')],
    [
      'Rejected or cancelled',
      current.filter((r) => ['rejected', 'cancelled', 'replaced'].includes(r.state)),
    ],
    ['Waste', current.filter((r) => r.state === 'waste')],
  ];
  const byPerson = new Map<
    string,
    { name: string; count: number; total: number; pending: number }
  >();
  for (const r of current) {
    const item = byPerson.get(r.beneficiaryId) ?? { name: r.name, count: 0, total: 0, pending: 0 };
    item.count++;
    if (pending.includes(r.state)) item.pending += r.amount;
    if (['approved', 'covered'].includes(r.state)) item.total += r.amount;
    byPerson.set(r.beneficiaryId, item);
  }
  return (
    <div>
      <h3>Executive order statistics</h3>
      <p>
        Requests created in the selected period, grouped by current status. Request value includes
        declined requests.
      </p>
      <div className="oo-stats">
        {groups.map(([label, items]) => (
          <div key={label}>
            <small>
              {label} · {items.length}
            </small>
            <strong>{money(items.reduce((sum, r) => sum + r.amount, 0))}</strong>
          </div>
        ))}
      </div>
      {!!byPerson.size && (
        <details>
          <summary>By beneficiary · {byPerson.size}</summary>
          {Array.from(byPerson.entries()).map(([id, r]) => (
            <div key={id} className="oo-row oo-member">
              <strong>
                {r.name} · {id.slice(-6)}
              </strong>
              <span>{r.count} requests</span>
              <span>Pending {money(r.pending)}</span>
              <span>Approved {money(r.total)}</span>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
function Settings({ data, p, done }: { data: Data; p: Props; done: () => void }) {
  const c = data.config!,
    { post, busy, error } = usePost(p, done);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void post({
          action: 'policy',
          revision: c.revision,
          perOrder: Math.round(Number(f.get('perOrder')) * 100),
          daily: Math.round(Number(f.get('daily')) * 100),
          directors: c.directors,
        });
      }}
    >
      <h3>Urgent verbal instructions</h3>
      <p>
        These limits cover urgent releases and supervisor conversions across all outlets. Set both
        to zero to disable those exceptions. Super admins can authorize conversions directly. Each
        decision records who made it.
      </p>
      <div className="oo-row">
        {(['perOrder', 'daily'] as const).map((k) => (
          <label key={k}>
            {k === 'daily' ? 'Daily limit' : 'Per order'} (NGN)
            <input
              name={k}
              type="number"
              step=".01"
              min={0}
              max={21474836.47}
              defaultValue={c[k] / 100}
              required
            />
          </label>
        ))}
      </div>
      <p>Manage authorised beneficiaries in Executive accounts.</p>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="oo-green">
        Save release limits
      </button>
    </form>
  );
}
function Decision({ data, p, r, done }: { data: Data; p: Props; r: Entry; done: () => void }) {
  const { post, busy, error } = usePost(p, done),
    [decision, select] = useState('');
  const proxy = data.admin && !r.mine && r.state === 'requested';
  const decisionLabel = (a: string) =>
    a === 'confirm' && proxy
      ? 'Accept on behalf'
      : a === 'personal' && !r.mine
        ? 'Return to till'
        : labels[a];
  return (
    <>
      <div className="oo-row">
        {r.actions.map((a) => (
          <button key={a} type="button" aria-pressed={decision === a} onClick={() => select(a)}>
            {decisionLabel(a)}
          </button>
        ))}
      </div>
      {decision && r.actions.includes(decision) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void post({
              action: 'decide',
              id: r.id,
              revision: r.revision,
              decision,
              ...Object.fromEntries(f.entries()),
            });
          }}
          key={decision}
        >
          {data.admin && !r.mine && (
            <p>Acting as super admin for {r.name}. Your name will appear in the history.</p>
          )}
          {decision === 'personal' ? (
            <label>
              Return to the till for collection
              <select name="method" required>
                <option value="">Select payment</option>
                {data.methods.map((m) => (
                  <option value={m} key={m}>
                    {pay[m]}
                  </option>
                ))}
              </select>
            </label>
          ) : decision === 'confirm' ? (
            proxy ? (
              <p>
                Accept {ref(r)} for <strong>{r.name}</strong> · {money(r.amount)}. The beneficiary
                stays the same. This releases the request for preparation and the hotel covers
                fulfilled items.
              </p>
            ) : (
              <p>Release for preparation if waiting. The hotel covers fulfilled items.</p>
            )
          ) : (
            <>
              {decision === 'reassign' && (
                <label>
                  New beneficiary for {ref(r)} · {money(r.amount)}
                  <select name="beneficiary" required>
                    <option value="">Select recipient</option>
                    {data.people
                      .filter(
                        (u) =>
                          u.id !== r.beneficiaryId &&
                          (!r.reassignTo || r.reassignTo.includes(u.id)),
                      )
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {person(u)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {decision === 'stop' && (
                <label className="oo-choice">
                  <input type="checkbox" required />
                  Kitchen confirmed preparation has not started
                </label>
              )}
              <label>
                Reason
                <ReasonField
                  category="order"
                  name="reason"
                  minLength={3}
                  maxLength={400}
                  required
                />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className="oo-green">
            {decision === 'confirm' && proxy
              ? 'Accept for ' + r.name
              : 'Apply · ' + decisionLabel(decision)}
          </button>
        </form>
      )}
    </>
  );
}
function BulkMove({
  rows,
  data,
  p,
  done,
}: {
  rows: Entry[];
  data: Data;
  p: Props;
  done: () => void;
}) {
  const [source, setSource] = useState(''),
    [selected, select] = useState<Entry[]>([]),
    [target, setTarget] = useState('');
  const { post, busy, error } = usePost(p, () => {
    select([]);
    setSource('');
    setTarget('');
    done();
  });
  const available = rows.filter((r) => r.actions.includes('reassign'));
  const groups = new Map<string, Entry[]>();
  for (const r of available) {
    const group = groups.get(r.beneficiaryId) ?? [];
    group.push(r);
    groups.set(r.beneficiaryId, group);
  }
  const options = Array.from(groups).filter(([, group]) => group.length >= 2);
  if (!options.length && !source) return null;
  const list = groups.get(source) ?? [];
  const recipients = data.people.filter(
    (u) => u.id !== source && selected.every((r) => !r.reassignTo || r.reassignTo.includes(u.id)),
  );
  const stale = selected.some(
    (r) => !list.some((item) => item.id === r.id && item.revision === r.revision),
  );
  const valid = !stale && selected.length >= 2 && recipients.some((u) => u.id === target);
  return (
    <details className="oo-bulk">
      <summary>Bulk move · Change beneficiary</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void post({
              action: 'bulkReassign',
              source,
              beneficiary: target,
              reason: new FormData(e.currentTarget).get('reason'),
              orders: selected.map(({ id, revision }) => ({ id, revision })),
            });
        }}
      >
        <fieldset disabled={busy}>
          <label>
            Move from
            <select
              required
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                select([]);
                setTarget('');
              }}
            >
              <option value="">Choose a beneficiary</option>
              {options.map(([id, group]) => (
                <option key={id} value={id}>
                  {group[0]?.name} · {group.length} orders
                </option>
              ))}
            </select>
          </label>
          {source && (
            <>
              <div className="oo-row">
                <button type="button" onClick={() => select(list.slice(0, 100))}>
                  {list.length > 100 ? 'Select first 100' : 'Select all shown'}
                </button>
                <button type="button" onClick={() => select([])}>
                  Clear selection
                </button>
                Choose 2–100 orders
              </div>
              <div className="oo-pick">
                {list.map((r) => {
                  const checked = selected.some((item) => item.id === r.id);
                  return (
                    <label key={r.id}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!checked && selected.length >= 100}
                        onChange={() =>
                          select(
                            checked
                              ? selected.filter((item) => item.id !== r.id)
                              : [...selected, r],
                          )
                        }
                      />
                      <span>
                        {ref(r)} · {r.outlet}
                        <small>
                          {new Date(r.created).toLocaleString('en-GB', { timeZone: data.zone })} ·{' '}
                          {r.state}
                        </small>
                      </span>
                      <strong>{money(r.amount)}</strong>
                    </label>
                  );
                })}
              </div>
              {stale && (
                <p role="alert">
                  An order changed. Clear the selection and review the orders again.
                </p>
              )}
              <strong>
                {selected.length} selected · {money(selected.reduce((sum, r) => sum + r.amount, 0))}
              </strong>
              <label>
                Move to
                <select required value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">Choose a new beneficiary</option>
                  {recipients.map((u) => (
                    <option key={u.id} value={u.id}>
                      {person(u)}
                    </option>
                  ))}
                </select>
              </label>
              {!recipients.length && <p>No recipient is eligible for every selected order.</p>}
              <label key={source}>
                Reason for all selected orders
                <ReasonField
                  category="order"
                  name="reason"
                  minLength={3}
                  maxLength={400}
                  required
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <button className="oo-green" disabled={!valid || busy}>
                {busy ? 'Moving…' : 'Move ' + selected.length + ' orders'}
              </button>
            </>
          )}
        </fieldset>
      </form>
    </details>
  );
}
function period(today: string, n: string) {
  const start = new Date(today + 'T00:00:00Z'),
    end = new Date(+start);
  if (n === 'Week') {
    start.setUTCDate(start.getUTCDate() - start.getUTCDay());
    end.setTime(+start + 6 * 86400000);
  }
  if (n === 'Month') {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  }
  if (n === 'Year') {
    start.setUTCMonth(0, 1);
    end.setUTCMonth(11, 31);
  }
  return [start, end].map((d) => d.toISOString().slice(0, 10)) as [string, string];
}
// Print only the selected record, independently of the current report or open decisions.
function printOrder(lines: string[]) {
  const sheet = document.createElement('pre');
  sheet.className = 'eo-print-one';
  sheet.textContent = lines.join('\n');
  document.body.append(sheet);
  document.body.classList.add('eo-printing');
  try {
    window.print();
  } finally {
    document.body.classList.remove('eo-printing');
    sheet.remove();
  }
}

function ExecutiveOrderTable({
  rows,
  stamp,
  details,
  print,
}: {
  rows: Entry[];
  stamp: (date: string) => string;
  details: (entry: Entry) => ReactNode;
  print: (entry: Entry) => void;
}) {
  const [open, setOpen] = useState<string>();
  const panel = useRef<HTMLDialogElement>(null);
  const selected = rows.find((r) => r.id === open);
  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);
  return (
    <div className="eo-table eo-orders">
      <table>
        <caption>Executive orders · {rows.length}</caption>
        <thead>
          <tr>
            {['Order / date', 'Beneficiary', 'Outlet', 'Decision', 'Amount', 'Actions'].map(
              (label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {!rows.length && (
            <tr>
              <td colSpan={6}>No matching requests.</td>
            </tr>
          )}
          {rows.map((r) => {
            const expanded = open === r.id;
            return (
              <tr key={r.id} data-selected={expanded}>
                <td>
                  <strong className="desk-id">{ref(r)}</strong>
                  <small>{times(r, stamp)}</small>
                  {r.dailyNumber && <small>Record ID: {r.dailyNumber}</small>}
                </td>
                <td>
                  {r.name}
                  <small>{r.purpose}</small>
                </td>
                <td>
                  {r.outlet}
                  <small>{r.destination}</small>
                </td>
                <td>
                  <span className="eo-decision" data-state={r.state}>
                    {r.state}
                  </span>
                  {r.reminder && <small>{r.reminder}</small>}
                </td>
                <td>{money(r.amount)}</td>
                <td>
                  <div className="eo-row-actions">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={'View ' + ref(r)}
                      title={'View ' + ref(r)}
                      onClick={() => setOpen(r.id)}
                    >
                      <Eye size={15} aria-hidden />
                      View
                    </button>
                    <button
                      type="button"
                      aria-label={'Print ' + ref(r)}
                      title={'Print ' + ref(r)}
                      onClick={() => print(r)}
                    >
                      <Printer size={15} aria-hidden />
                      Print
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <dialog
        ref={panel}
        className="eo-side"
        aria-label="Executive order details"
        onClose={() => setOpen(undefined)}
      >
        {selected && (
          <>
            <header>
              <div>
                <small>Executive order</small>
                <strong>{ref(selected)}</strong>
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => panel.current?.close()}
              >
                <X size={18} />
              </button>
            </header>
            <section key={selected.id}>
              <div className="eo-identity">
                <div>
                  <h3>{selected.name}</h3>
                  {selected.outlet}
                </div>
                <span className="eo-decision" data-state={selected.state}>
                  {selected.state}
                </span>
              </div>
              {selected.dailyNumber && <small>Record ID · {selected.dailyNumber}</small>}
              <div className="eo-amount">
                <strong>{money(selected.amount)}</strong>
                <button type="button" onClick={() => print(selected)}>
                  <Printer size={16} /> Print order
                </button>
              </div>
              {details(selected)}
            </section>
          </>
        )}
      </dialog>
    </div>
  );
}

export function OwnerOrders(p: Props) {
  const workspace = !!p.page;
  const [allDates, setAllDates] = useState(workspace);
  const [filtersOpen, setFiltersOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 760,
  );
  const [query, search] = useState('');
  const [dimension, setDimension] = useState('Beneficiary');
  const Panel = p.registerPage ? RegisterPage : WindowBox;
  const [open, toggle] = useState(!!p.registerPage),
    [localView, change] = useState(p.registerPage ? 'all' : 'inbox'),
    [range, set] = useState(['', '']),
    [filters, filter] = useState<string[]>([]),
    [msg, say] = useState('');
  const [conversionNumber, setConversionNumber] = useState('');
  const key = ['owner-orders', p.propertyId, p.operator, p.admin ? 'admin' : 'staff'];
  const inbox = useQuery({
    queryKey: [...key, 'inbox'],
    queryFn: () => p.request<Data>(url(p) + '?view=inbox').then(orderReport),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (p.admin || p.registerPage) return;
    const review = (event: Event) => {
      const detail = (event as CustomEvent<{ property: string; number: string }>).detail;
      if (detail.property !== p.propertyId) return;
      setConversionNumber(detail.number);
      change('inbox');
      say('');
      toggle(true);
    };
    window.addEventListener('executive-order:review', review);
    return () => window.removeEventListener('executive-order:review', review);
  }, [p.propertyId, p.admin]);
  const tabs = executivePages(inbox.data);
  const view = p.page ?? localView;
  const permitted = workspace ? tabs.some((t) => t.id === view) : true;
  const dated = !['inbox', 'accounts', 'policy'].includes(view);
  const summary = workspace && ['overview', 'reports', 'audit'].includes(view);
  const apiView =
    dated && (workspace || view === 'all') && allDates
      ? 'history'
      : ['overview', 'reports', 'requests', 'audit'].includes(view)
        ? 'all'
        : view;
  const report = useQuery({
    queryKey: [...key, view, allDates, ...range],
    enabled: open && permitted && view !== 'inbox',
    refetchInterval: workspace && dated ? 60000 : false,
    queryFn: () =>
      p
        .request<Data>(url(p) + '?view=' + apiView + '&from=' + range[0] + '&to=' + range[1])
        .then(orderReport),
    retry: false,
    gcTime: 0,
  });
  const current = view === 'inbox' ? inbox : report,
    d = current.data,
    count = Array.isArray(inbox.data?.entries)
      ? inbox.data.entries.filter((r) => r.attention).length
      : 0;
  const keys = ['beneficiaryId', 'outlet', 'purpose', 'state'] as const;
  const pool =
      d?.entries?.filter((r) => {
        if (view === 'mine') return r.mine;
        if (view === 'requests') return r.own;
        if (workspace && (summary || view === 'all'))
          return inbox.data?.canReport ? r.inReportScope === true : r.mine || r.own;
        return true;
      }) ?? [],
    rows = pool.filter(
      (r) =>
        keys.every((k, i) => !filters[i] || filters[i] === r[k]) &&
        (!query.trim() ||
          [
            r.number,
            r.dailyNumber,
            r.id,
            r.name,
            r.creatorName,
            r.destination,
            r.outlet,
            r.purpose,
            ...r.lines.map((l) => l.name),
            ...r.history.flatMap((h) => [h.name, h.reason, h.batchId]),
          ]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase())),
    );
  const stamp = (s: string) =>
    new Date(s).toLocaleString('en-GB', {
      timeZone: d?.zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const done = () => {
    say('Saved.');
    void current.refetch();
  };
  const amounts = (test: (r: Entry) => boolean) =>
    money(rows.filter(test).reduce((n, r) => n + r.amount, 0));
  const totals = [
    'Opening exceptions ' + amounts((r) => !!r.opening),
    'Added ' + amounts((r) => !!r.addition),
    'Resolved ' + amounts((r) => !!(r.opening || r.addition) && !r.closing),
    'Closing exceptions ' + amounts((r) => !!r.closing),
    'Covered ' + amounts((r) => r.state === 'covered' && !!r.addition),
    'Disputed ' + amounts((r) => r.state === 'disputed' && !!r.closing),
  ];
  const age = (r: Entry) =>
    Math.max(0, Math.floor((Date.now() - Date.parse(r.created)) / 60000)) + ' min';
  const oldest = rows.at(-1);
  const beginning =
    dated && (workspace || view === 'all') && allDates
      ? oldest
        ? new Intl.DateTimeFormat('sv-SE', { timeZone: d?.zone }).format(new Date(oldest.created))
        : d?.today
      : range[0] || d?.today;
  const statementLines = () => [
    d?.hotel || '',
    'Executive order statement · ' + beginning + ' – ' + (range[1] || d?.today) + ' · ' + d?.zone,
    ...reportPrintDates({
      zone: d?.zone ?? 'UTC',
      day: beginning || d!.today,
      through: range[1] || d!.today,
    }).map(([label, value]) => label + ': ' + value),
    ...totals,
    ...rows.flatMap(orderLines),
  ];
  function orderLines(r: Entry) {
    return [
      times(r, stamp) +
        ' · ' +
        ref(r) +
        ' · ' +
        r.outlet +
        ' · ' +
        r.name +
        ' · ' +
        r.purpose +
        ' · ' +
        r.state +
        ' · ' +
        money(r.amount),
      ...(r.dailyNumber ? ['Record ID: ' + r.dailyNumber] : []),
      (r.closing ? 'Open · ' + age(r) + ' · ' : '') +
        r.destination +
        ' · ' +
        r.creatorName +
        ' · ' +
        r.guests +
        (r.guests === 1 ? ' guest ' : ' guests ') +
        (r.occasion || ''),
      ...r.lines.map(
        (l) => l.qty + ' x ' + l.name + ' ' + (l.options || []).join(', ') + ' ' + money(l.amount),
      ),
      'VAT ' +
        money(r.charges.vat) +
        ' · Service ' +
        money(r.charges.service) +
        ' · Total ' +
        money(r.amount),
      ...r.history.map(
        (h) =>
          stamp(h.at) +
          ' · ' +
          h.name +
          (h.authority === 'group_admin' ? ' (super admin)' : '') +
          ' · ' +
          h.action +
          (h.fromName ? ' · ' + h.fromName + ' → ' + h.toName : '') +
          ' ' +
          (h.reason || '') +
          (h.batchId ? ' · Batch ' + h.batchId : ''),
      ),
    ];
  }
  const details = (r: Entry) =>
    d && (
      <>
        <p>
          {times(r, stamp)} · {r.destination} · Entered by {r.creatorName}{' '}
          {r.closing && ' · Open ' + age(r)} · {r.status || 'Not sent to kitchen'}
        </p>
        <strong>
          {r.purpose} {r.occasion} · {r.guests} {r.guests === 1 ? 'guest' : 'guests'}
        </strong>
        {r.lines.map((l, i) => (
          <div key={i} className="oo-item">
            <span>
              {l.qty} × {l.name} {l.options?.join(', ')}
            </span>
            <b>{money(l.amount)}</b>
          </div>
        ))}
        <p>
          VAT {money(r.charges.vat)} · Service {money(r.charges.service)} · Total {money(r.amount)}
        </p>
        <strong>Order history</strong>
        {r.history.map((h, i) => (
          <small key={i}>
            {stamp(h.at)} · {h.name}
            {h.authority === 'group_admin' && ' (super admin)'} · {h.action}{' '}
            {h.fromName && (
              <b>
                {h.fromName} → {h.toName}
              </b>
            )}{' '}
            {h.reason} {h.batchId && <span> · Batch {h.batchId}</span>}
          </small>
        ))}
        {r.state === 'correction' && r.own && (
          <p>
            Review the corrected basket and choose this request under Replace a returned request.
          </p>
        )}
        <Decision p={p} r={r} data={d} done={done} key={r.revision} />
      </>
    );
  const orderTable =
    (view === 'all' || (workspace && ['overview', 'requests', 'inbox'].includes(view))) && d ? (
      <ExecutiveOrderTable
        key={p.propertyId + view}
        rows={rows}
        stamp={stamp}
        details={details}
        print={(r) =>
          printOrder([
            d.hotel,
            'EXECUTIVE ORDER · ' + ref(r),
            d.zone,
            'Kitchen status · ' + (r.status || 'Not sent to kitchen'),
            '',
            ...orderLines(r),
          ])
        }
      />
    ) : null;

  if (p.registerPage && (workspace ? !permitted : !inbox.data?.canReport))
    return (
      <p role="status">
        {inbox.isPending
          ? 'Checking report access…'
          : inbox.isError
            ? 'Unable to load the report.'
            : 'You do not have access to this Executive Orders page.'}
      </p>
    );
  return (
    <>
      {!p.registerPage && (
        <button
          type="button"
          className={'oo-launch ' + (p.admin ? 'oo-admin' : '')}
          disabled={inbox.data?.canOpen === false}
          aria-label="Executive orders"
          title="Executive orders"
          onClick={() => {
            setConversionNumber('');
            toggle(true);
            change(p.reporting ? 'all' : 'inbox');
            say('');
            filter([]);
            void inbox.refetch();
          }}
        >
          <BookUser size={19} />
          {(p.admin || p.reporting) && 'Executive orders'}
          {!!count && <b>{count}</b>}
        </button>
      )}
      {open && (
        <Panel title="Executive orders" close={() => toggle(false)}>
          {workspace ? (
            <div className="eo-head">
              <div>
                <small>
                  {inbox.data?.hotel} ·{' '}
                  {inbox.data?.canReport && (summary || view === 'all')
                    ? 'Authorised outlets'
                    : 'Executive orders'}
                </small>
                <h1>
                  {view === 'overview'
                    ? 'Executive orders'
                    : tabs.find((t) => t.id === view)?.label}
                </h1>
              </div>
              <div className="eo-tools">
                {p.startOrder}
                {dated && (
                  <button aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
                    Filters
                  </button>
                )}
                <button disabled={current.isFetching} onClick={() => void current.refetch()}>
                  {current.isFetching ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </div>
          ) : null}
          {workspace ? (
            <nav className="eo-nav" aria-label="Executive orders pages">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  aria-pressed={view === t.id}
                  onClick={() => p.navigatePage?.(t.id)}
                >
                  {t.label}
                  {t.id === 'inbox' && count > 0 ? ' (' + count + ')' : ''}
                </button>
              ))}
            </nav>
          ) : (
            <div className="oo-row">
              {Object.entries({
                ...(!p.reporting ? { inbox: 'To review', mine: 'My statement' } : {}),
                ...(inbox.data?.admin ? { accounts: 'Executive accounts' } : {}),
                ...(inbox.data?.canReport ? { all: 'Register' } : {}),
                ...(p.admin && inbox.data?.admin ? { policy: 'Settings' } : {}),
              }).map(([v, n]) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => {
                    change(v);
                    setAllDates(false);
                    filter([]);
                    say('');
                  }}
                >
                  {n}
                </button>
              ))}
              <button onClick={() => void current.refetch()}>Refresh</button>
            </div>
          )}
          {view === 'inbox' && inbox.data?.canConvert && (
            <ConversionLookup
              key={conversionNumber}
              p={p}
              initial={conversionNumber || undefined}
              done={() => {
                say('Converted. Awaiting owner or director review.');
                void current.refetch();
              }}
            />
          )}
          {msg && <div role="status">{msg}</div>}
          {dated && (!workspace || filtersOpen) && (
            <div className="oo-row">
              {(workspace || view === 'all') && (
                <button
                  aria-pressed={allDates}
                  onClick={() => {
                    setAllDates(true);
                    set(['', '']);
                    filter([]);
                  }}
                >
                  All dates
                </button>
              )}
              {['Today', 'Week', 'Month', 'Year'].map((n) => (
                <button
                  key={n}
                  onClick={() => {
                    setAllDates(false);
                    if (inbox.data) set(period(inbox.data.today, n));
                  }}
                >
                  {n}
                </button>
              ))}
              {[0, 1].map((i) => (
                <input
                  key={i}
                  aria-label={i ? 'To' : 'From'}
                  type="date"
                  value={dated && allDates ? '' : range[i] || inbox.data?.today || ''}
                  onChange={(e) => {
                    setAllDates(false);
                    set(
                      range.map(
                        (v, j) => (j === i ? e.target.value : v) || inbox.data?.today || '',
                      ),
                    );
                  }}
                />
              ))}
            </div>
          )}
          {current.isError ? (
            <p role="alert">Unable to load orders. Check dates and connection, then refresh.</p>
          ) : !d ? (
            'Loading…'
          ) : view === 'accounts' ? (
            d.config && <Accounts data={d} p={p} done={done} key={d.config.revision} />
          ) : view === 'policy' ? (
            d.config && <Settings data={d} p={p} done={done} key={d.config.revision} />
          ) : (
            <>
              {(!workspace || !dated || filtersOpen) && (
                <div className="oo-row eo-filters">
                  {workspace && (
                    <input
                      type="search"
                      aria-label="Find an executive order"
                      placeholder="Order, item, staff or batch"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  )}
                  {keys.map((k, i) => (
                    <select
                      aria-label={k}
                      key={k}
                      value={filters[i] || ''}
                      onChange={(e) =>
                        filter(keys.map((_, j) => (j === i ? e.target.value : filters[j] || '')))
                      }
                    >
                      <option value="">
                        {['All people', 'All outlets', 'All purposes', 'All decisions'][i]}
                      </option>
                      {Array.from(new Set(pool.map((r) => r[k]))).map((n) => (
                        <option key={n} value={n}>
                          {i === 0
                            ? pool.find((x) => x.beneficiaryId === n)?.name + ' · ' + n.slice(-6)
                            : n}
                        </option>
                      ))}
                    </select>
                  ))}
                  {workspace && (!!query || filters.some(Boolean)) && (
                    <button
                      onClick={() => {
                        search('');
                        filter([]);
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )}
              {summary ? (
                <ExecutiveReport
                  rows={rows}
                  view={view}
                  hotel={d.hotel}
                  zone={d.zone}
                  start={allDates ? '' : range[0] || d.today}
                  end={allDates ? '' : range[1] || d.today}
                  dimension={dimension}
                  setDimension={setDimension}
                  save={p.save}
                  notify={say}
                  orderTable={orderTable}
                />
              ) : (
                <>
                  <BulkMove
                    key={JSON.stringify([p.propertyId, view, filters, range, allDates, query])}
                    rows={rows}
                    data={d}
                    p={p}
                    done={done}
                  />
                  {workspace && view === 'inbox' && (
                    <p>
                      {rows.length} open requests · All dates · Select View to review order details
                      and available decisions.
                    </p>
                  )}
                  {view === 'all' && (
                    <details className="eo-register-stats">
                      <summary>Order statistics and beneficiary breakdown</summary>
                      <Statistics rows={rows} />
                    </details>
                  )}
                  {view !== 'inbox' && (
                    <>
                      <div className="oo-row">
                        {totals.map((t) => (
                          <strong key={t}>{t}</strong>
                        ))}
                      </div>
                      <button
                        onClick={async () => {
                          try {
                            const lines = statementLines();
                            if (p.save) say(await p.save(lines));
                            else {
                              const a = document.createElement('a');
                              a.href = URL.createObjectURL(
                                new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }),
                              );
                              a.download = 'Owner-statement-' + d.today + '.txt';
                              a.click();
                              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                            }
                          } catch (e) {
                            say(note(e));
                          }
                        }}
                      >
                        {p.save ? 'Save statement PDF' : 'Download statement'}
                      </button>
                      {workspace && !p.save && (
                        <>
                          <button onClick={() => window.print()}>Print statement</button>
                          <pre className="eo-statement">{statementLines().join('\n')}</pre>
                        </>
                      )}
                    </>
                  )}
                  {orderTable ?? (
                    <>
                      {!rows.length && <p className="oo-empty">No matching requests.</p>}
                      {rows.map((r) => (
                        <details key={r.id} className="eo-entry">
                          <summary>
                            {r.name} · {r.outlet} · <span className="desk-id">{ref(r)}</span> ·{' '}
                            {money(r.amount)} <b>{r.state}</b> {r.reminder}
                          </summary>
                          {details(r)}
                        </details>
                      ))}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </Panel>
      )}
    </>
  );
}
