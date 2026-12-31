import { OrderTimes } from './order-times';
import { BillDetails, OutletAmounts } from './shared-bill.js';
import { ReasonField } from '@hotelqr/report-ui';
import { OrderNotes } from './assisted-orders/order-notes.js';
import { EditUnpaid } from './assisted-orders/edit-unpaid.js';
import { OrderTransactionButton } from './transactions.js';
import { Ban, ReceiptText, WalletCards } from 'lucide-react';
import { matchesOrderLabel } from './assisted-orders/order-label-search.js';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, X, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { automaticReceipt, PrintOrder } from './assisted-orders/print-order.js';
import './split-sales.css';

export type Sale = {
  placedAt?: string;
  bill?: import('./shared-bill.js').SharedBill;
  canCorrect: boolean;
  itemCredit?: number;
  voided: boolean;
  corrections: {
    id: string;
    at: string;
    action: string;
    reason: string;
    actor: string;
    lines?: {
      code: string;
      name: string;
      staff: string | null;
      outlet: string;
      qty: number;
      amount: number;
    }[];
    amount: number;
    code: string;
  }[];
  tenders: {
    id: string;
    at: string;
    amount: number;
    method: string;
    ref: string;
    shared: boolean;
  }[];
  id: string;
  order_id: string;
  section: string;
  number: string;
  code: string;
  version: number;
  location: string;
  name: string | null;
  outlet: string;
  destination: string;
  source: string;
  orderedBy?: string | null;
  sourceName: string;
  currency: string;
  remaining: number;
  net: number;
  paid: number;
  due: number;
  total: number;
  revision: number;
  method: string;
  active: boolean;
  shared: boolean;
  status: string;
  service: number;
  claim: boolean;
  manage: boolean;
  collectors: string[];
  operator: string | null;
  sourceAccess: boolean;
  destinationAccess: boolean;
  canRequest: boolean;
  items: { name: string; qty: number; amount: number }[];
  collected: { name: string; amount: number }[];
};
type Ledger = {
  rows: Sale[];
  policy: { portions: boolean; partial: boolean } | null;
  operators: Record<string, { name: string; id: string }[]>;
};
export function SplitSales({
  property,
  order,
  site,
  initialDay = '',
  label = 'Split sales',
}: {
  property: string;
  order?: string;
  site?: string;
  initialDay?: string;
  label?: string;
}) {
  const [open, set] = useState(false);
  return (
    <>
      <button type="button" className="ops-button" onClick={() => set(true)}>
        <ArrowRightLeft size={16} /> {label}
      </button>
      {open &&
        createPortal(
          <SalesPanel
            property={property}
            order={order}
            site={site}
            initialDay={initialDay}
            close={() => set(false)}
          />,
          document.body,
        )}
    </>
  );
}
export function SalesPanel({
  inline,
  initialFilter = '',
  property,
  order,
  site,
  initialDay,
  close,
}: {
  property: string;
  order?: string;
  site?: string;
  inline?: string;
  initialFilter?: string;
  initialDay: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (inline) return;
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const [day, date] = useState(initialDay),
    [direction, side] = useState('all'),
    [search, find] = useState(''),
    [filter, show] = useState(initialFilter),
    [selected, pick] = useState(''),
    [busy, wait] = useState(false),
    [notice, say] = useState('');
  const base = '/api/v1/staff/pos-operations/' + property + '/sales';
  const url =
    base +
    '?' +
    new URLSearchParams({ ...(order ? { order } : day ? { day } : {}), ...(site ? { site } : {}) });
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ['split-sales', currentUser()?.id, url],
    queryFn: () => api<Ledger>(url),
    gcTime: 0,
    retry: false,
    refetchInterval: selected || busy ? false : 15000,
  });
  const [focused, focus] = useState('');
  const rows = (q.data?.rows ?? []).filter(
    (s) =>
      (direction === 'all' ||
        ((direction === 'sent' ? s.sourceAccess : s.destinationAccess) &&
          s.source !== s.destination)) &&
      (!filter ||
        (filter === 'missing'
          ? !s.name
          : filter === 'paid'
            ? s.active && !s.due
            : s.active && s.due > 0)) &&
      (matchesOrderLabel(search, {
        paymentState: !s.active ? null : s.due > 0 ? 'pending' : 'paid',
        status: s.status,
        split: true,
      }) ??
        [
          s.number,
          s.location,
          s.code,
          s.outlet,
          s.orderedBy,
          s.sourceName,
          s.name,
          s.section,
          ...s.items.map((i) => i.name),
          ...(s.bill?.portions.flatMap((p) => [p.code, p.outlet, ...p.items.map((i) => i.name)]) ??
            []),
        ]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const chosen = rows.find((r) => r.id === focused) ?? rows[0];
  const billCount = new Set(rows.map((r) => r.order_id)).size;
  const dueByCurrency = new Map<string, number>();
  for (const row of rows)
    if (row.active)
      dueByCurrency.set(row.currency, (dueByCurrency.get(row.currency) ?? 0) + row.due);
  const send = async (s: Sale, fields: FormData) => {
    if (busy) return;
    wait(true);
    say('');
    try {
      const mode = fields.get('mode');
      const request = fields.get('request');
      if (fields.has('correction')) {
        const paymentId = String(fields.get('correction') || '');
        const payment = s.tenders.find((t) => t.id === paymentId);
        if (!s.canCorrect || !fields.has('confirm') || (paymentId && !payment))
          throw new Error('Refresh and review the split bill first.');
        const result = await api<{ remaining: number }>(
          '/api/v1/staff/transactions/split-correction',
          {
            method: 'POST',
            body: JSON.stringify({
              orderId: s.order_id,
              sale: s.id,
              version: s.version,
              revision: s.revision,
              remaining: s.remaining,
              amountMinor: payment?.amount ?? s.due,
              paymentId: paymentId || undefined,
              confirm: true,
              reason: fields.get('reason'),
            }),
          },
        );
        say(
          (payment ? 'Payment voided. ' : 'Portion voided. ') +
            'Bill balance ' +
            new Intl.NumberFormat('en-NG', { style: 'currency', currency: s.currency }).format(
              result.remaining / 100,
            ),
        );
      } else if (request) {
        await api('/api/v1/staff/support/' + property + '/requests', {
          method: 'POST',
          body: JSON.stringify({
            kind: request,
            orderNumber: s.number,
            reason: fields.get('reason'),
            split: { order: s.order_id, sale: s.id, revision: s.revision },
          }),
        });
        say('Sent for independent review. Track the request in Staff support.');
      } else if (mode) {
        const collector = String(fields.get('collector'));
        const amountMinor =
          mode === 'portion'
            ? s.due
            : mode === 'partial'
              ? Math.round(Number(fields.get('amount')) * 100)
              : s.remaining;
        const result = await api<{ paymentId: string }>(
          '/api/v1/staff/outlets/' +
            collector +
            '/manual-payments/' +
            s.order_id +
            '/split-confirm',
          {
            method: 'POST',
            body: JSON.stringify({
              amountMinor,
              expectedMethod: s.method,
              reference: String(fields.get('ref') || '').trim() || undefined,
              review: {
                sale: s.id,
                revision: s.revision,
                mode,
                due: s.due,
                remaining: s.remaining,
                verified: fields.has('verified'),
              },
            }),
          },
        );
        const settled = amountMinor === s.remaining;
        say(
          settled
            ? 'Full bill paid.' + (await automaticReceipt(collector, s.order_id, result.paymentId))
            : 'Payment recorded. Check the remaining balance.',
        );
      } else {
        await api(base + '/' + s.id, {
          method: 'POST',
          body: JSON.stringify({
            version: s.version,
            ...(fields.has('staff')
              ? { staffId: fields.get('staff'), reason: fields.get('reason') }
              : {}),
          }),
        });
        say('Sales assignment saved.');
      }
      pick('');
      await client.invalidateQueries();
    } catch (e) {
      say(e instanceof Error ? e.message : 'Action unconfirmed. Refresh before retrying.');
      await q.refetch();
    } finally {
      wait(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className={inline ? 'sales-dialog inline-sales' : 'sales-dialog'}
      open={inline ? true : undefined}
      aria-label="Split sales"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <div>
          <small>Split orders</small>
          <h2>{inline || 'Split sales'}</h2>
        </div>
        {!q.isError && !!rows.length && (
          <div className="sales-rollup">
            <span>
              {billCount} {billCount === 1 ? 'bill' : 'bills'}
            </span>
            <span>{rows.filter((r) => r.active && !r.name).length} unassigned</span>
            {[...dueByCurrency].map(([currency, n]) => (
              <strong key={currency}>
                {new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(n / 100)}{' '}
                due on shown portions
              </strong>
            ))}
          </div>
        )}
        <button
          aria-label="Refresh split sales"
          disabled={busy || !!selected}
          onClick={() => void q.refetch()}
        >
          <RefreshCw size={17} />
        </button>
        {!inline && (
          <button aria-label="Close split sales" disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        )}
      </header>
      <fieldset
        disabled={busy || !!selected}
        className="sales-filter"
        style={{ margin: 0, minWidth: 0, border: 0 }}
      >
        <input
          type="search"
          placeholder="Room, ID, outlet, staff or item"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {!order && (
          <>
            <input
              aria-label="Sales date"
              type="date"
              value={day}
              onChange={(e) => date(e.target.value)}
            />
            <button aria-pressed={!day} onClick={() => date('')}>
              Open bills
            </button>
          </>
        )}
        {!order && (
          <select
            aria-label="Order direction"
            value={direction}
            onChange={(e) => side(e.target.value)}
          >
            <option value="all">Both sides</option>
            <option value="sent">Sent</option>
            <option value="received">Received</option>
          </select>
        )}
        <select aria-label="Sales filter" value={filter} onChange={(e) => show(e.target.value)}>
          <option value="">All portions</option>
          <option value="missing">Unassigned</option>
          <option value="due">Not Paid</option>
          <option value="paid">Paid</option>
        </select>
      </fieldset>
      <p role="status">
        {selected && !busy && (
          <button type="button" onClick={() => pick('')}>
            Close action
          </button>
        )}{' '}
        {notice ||
          (q.isError
            ? 'Unable to load sales. Refresh before continuing.'
            : q.isFetching
              ? 'Loading…'
              : !rows.length
                ? 'No matching portions. Select a date to see settled bills.'
                : rows.length +
                  (rows.length === 1 ? ' portion' : ' portions') +
                  ' · Select a portion to review the full guest bill.')}
      </p>
      <section className="sale-browser">
        {!q.isError && chosen && (
          <nav aria-label="Choose a portion">
            {rows.map((r) => {
              const format = new Intl.NumberFormat('en-NG', {
                style: 'currency',
                currency: r.currency,
              });
              const money = (value: number) => format.format(value / 100);
              return (
                <button
                  type="button"
                  key={r.id}
                  disabled={busy || !!selected}
                  aria-pressed={chosen.id === r.id}
                  onClick={() => {
                    focus(r.id);
                    pick('');
                    say('');
                  }}
                >
                  <span>
                    <strong>
                      {r.location} · {r.code}
                    </strong>
                    <small>
                      {r.sourceName} → {r.outlet}
                    </small>
                  </span>
                  <span>
                    <small>Order total</small>
                    <strong>{money(r.bill?.total ?? r.total)}</strong>
                    <small>
                      {!r.active
                        ? r.status
                        : r.due
                          ? 'Portion due · ' + money(r.due)
                          : r.net
                            ? 'Paid'
                            : 'No charge'}
                    </small>
                  </span>
                  <OutletAmounts bill={r.bill} money={money} />
                </button>
              );
            })}
          </nav>
        )}
        {!q.isError &&
          chosen &&
          [chosen].map((s) => {
            const money = (n: number) =>
              new Intl.NumberFormat('en-NG', { style: 'currency', currency: s.currency }).format(
                n / 100,
              );
            const key = [s.id, s.revision, s.version, s.method, s.remaining, s.due].join('-');
            return (
              <article key={key} data-open={s.active && s.due > 0}>
                <div className="sale-line">
                  <div>
                    <strong>
                      {s.location} · {s.outlet}
                    </strong>{' '}
                    <b>{s.section}</b>
                    <small>
                      {s.number} · Record ID {s.code} · From {s.sourceName} · Ordered by{' '}
                      {s.orderedBy || 'Unknown'}
                    </small>
                    <OrderTimes order={s} />
                  </div>
                  <div>
                    <strong>{money(s.net)}</strong>
                    <small>
                      {!s.active
                        ? s.voided
                          ? 'Portion voided'
                          : s.method === 'owner_internal'
                            ? 'Internal'
                            : s.status
                        : s.due
                          ? (s.paid ? 'Partial · ' : 'Not Paid · ') + money(s.due)
                          : s.net
                            ? 'Paid'
                            : 'No charge'}
                    </small>
                  </div>
                </div>
                {s.bill ? (
                  <BillDetails bill={s.bill} money={money} />
                ) : (
                  <p>
                    {!!s.itemCredit && <b>Voided · {money(s.itemCredit)} </b>}
                    {s.items.map((i) => i.qty + ' × ' + i.name).join(' · ')}
                    {s.service ? ' · Service ' + money(s.service) : ''}
                  </p>
                )}
                <small>
                  {s.collected
                    .map((c) => 'Settled via ' + c.name + ' ' + money(c.amount))
                    .join(' · ')}{' '}
                  {!s.bill &&
                    s.active &&
                    (s.collected.length ? ' · Bill balance ' : 'Bill balance ') +
                      money(s.remaining) +
                      ' of ' +
                      money(s.total)}
                </small>
                <div className="sale-line">
                  <strong>Sales credit · {s.name || 'Unassigned'}</strong>
                  {s.claim && s.active && (
                    <button disabled={busy} onClick={() => void send(s, new FormData())}>
                      Take sale
                    </button>
                  )}
                  {s.manage && s.active && (
                    <button
                      disabled={busy}
                      onClick={() => pick(selected === key + 'move' ? '' : key + 'move')}
                    >
                      Assign / move
                    </button>
                  )}
                  {!!s.collectors.length &&
                    s.active &&
                    !s.shared &&
                    s.remaining > 0 &&
                    ['manual_pos', 'manual_transfer'].includes(s.method) && (
                      <button disabled={busy} onClick={() => pick(selected === key ? '' : key)}>
                        <WalletCards size={16} /> Mark paid
                      </button>
                    )}
                  {s.operator && (
                    <>
                      <OrderNotes outletId={s.operator} reference={s.order_id} />
                      {s.active &&
                        !s.shared &&
                        s.remaining === s.total &&
                        s.total > 0 &&
                        ['placed', 'accepted', 'preparing'].includes(s.status) && (
                          <EditUnpaid
                            outletId={s.operator}
                            reference={s.order_id}
                            disabled={busy}
                          />
                        )}
                      {s.sourceAccess && (
                        <OrderTransactionButton
                          property={property}
                          operator={currentUser()!.id}
                          site={{ id: s.source, name: s.sourceName }}
                          number={s.number}
                          disabled={busy}
                        />
                      )}
                    </>
                  )}
                  {s.canRequest && s.active && !s.shared && (
                    <>
                      {s.status === 'placed' && s.remaining === s.total && (
                        <button
                          disabled={busy}
                          type="button"
                          aria-label="Request cancellation"
                          title="Request cancellation"
                          onClick={() => pick(key + 'cancel')}
                        >
                          <Ban size={17} />
                        </button>
                      )}
                      <button
                        disabled={busy}
                        type="button"
                        aria-label="Request void"
                        title="Request void"
                        onClick={() => pick(key + 'void')}
                      >
                        <ReceiptText size={17} /> Request void
                      </button>
                    </>
                  )}
                  {s.operator && s.active && (
                    <PrintOrder outletId={s.operator} reference={s.order_id} label="Print" />
                  )}
                </div>
                {s.canCorrect && (
                  <>
                    {s.active && !s.shared && (
                      <div className="sale-line">
                        {s.status === 'placed' &&
                          s.due > 0 &&
                          !s.paid &&
                          s.due === s.net &&
                          !s.itemCredit &&
                          !s.corrections.some((c) => c.lines?.length) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => pick(key + 'correct')}
                            >
                              <Ban size={16} /> Void portion · {money(s.due)}
                            </button>
                          )}
                        {s.tenders.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            disabled={busy}
                            onClick={() => pick(key + 'correct' + t.id)}
                          >
                            <Ban size={16} /> Void payment · {money(t.amount)} ·{' '}
                            {t.ref || t.id.slice(-8)}
                          </button>
                        ))}
                      </div>
                    )}
                    {s.active &&
                      selected.startsWith(key + 'correct') &&
                      (() => {
                        const ref = selected.slice((key + 'correct').length);
                        const t = s.tenders.find((x) => x.id === ref);
                        if (ref && !t)
                          return (
                            <p role="alert">The payment has changed. Refresh and check again.</p>
                          );
                        return (
                          <form
                            key={selected}
                            onSubmit={(e) => {
                              e.preventDefault();
                              void send(s, new FormData(e.currentTarget));
                            }}
                          >
                            <input type="hidden" name="correction" value={ref} />
                            <strong>
                              {t ? 'Void manual payment' : 'Void unpaid portion'} · {s.number} ·{' '}
                              {s.code}
                            </strong>
                            {t ? (
                              <p>
                                {t.method.replaceAll('_', ' ')} · {t.ref} ·{' '}
                                {new Date(t.at).toLocaleString()} · {money(t.amount)}.{' '}
                                {t.shared
                                  ? 'The full receipt will be reversed across the bill. '
                                  : ''}
                                No money will be refunded. Use Finance for actual funds received.
                              </p>
                            ) : (
                              <p>
                                Cancel the waiting {s.section} ticket for {s.outlet} and release its
                                reserved stock. Other portions keep their balances.
                              </p>
                            )}
                            <strong>
                              Bill balance {money(s.remaining)} →{' '}
                              {money(t ? s.remaining + t.amount : s.remaining - s.due)}
                            </strong>
                            <label>
                              Reason
                              <ReasonField
                                category="split"
                                name="reason"
                                required
                                minLength={5}
                                maxLength={200}
                              />
                            </label>
                            <label>
                              <input type="checkbox" name="confirm" required />
                              {t
                                ? 'I verified this entry was made in error and no funds were received.'
                                : 'I verified this portion has not been prepared or served.'}
                            </label>
                            <button type="button" onClick={() => pick('')} disabled={busy}>
                              Back
                            </button>
                            <button disabled={busy}>Confirm void</button>
                          </form>
                        );
                      })()}
                    {!!s.corrections.length && (
                      <details>
                        <summary>Correction history · {s.corrections.length}</summary>
                        {s.corrections.map((c) => (
                          <p key={c.id}>
                            <strong>
                              {c.action === 'order.full_void'
                                ? 'Full bill voided'
                                : c.action === 'order.void_assigned'
                                  ? 'Previous void assigned'
                                  : c.action === 'order.items_voided'
                                    ? 'Items voided'
                                    : c.code +
                                      ' · ' +
                                      (c.action === 'split.payment.voided'
                                        ? 'Payment voided'
                                        : 'Portion voided')}{' '}
                              · {money(c.amount)}
                            </strong>
                            {c.lines?.map((l, i) => (
                              <small key={i} style={{ display: 'block' }}>
                                {l.code} · {l.outlet} · {l.staff ?? 'Unassigned'} · {l.qty} ×{' '}
                                {l.name} · {money(l.amount)}
                              </small>
                            ))}
                            <small style={{ display: 'block' }}>
                              {c.actor} · {new Date(c.at).toLocaleString()} · {c.reason}
                            </small>
                          </p>
                        ))}
                      </details>
                    )}
                  </>
                )}
                {[key + 'cancel', key + 'void'].includes(selected) && (
                  <form
                    key={selected}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send(s, new FormData(e.currentTarget));
                    }}
                  >
                    <input type="hidden" name="request" value={selected.slice(key.length)} />
                    <strong>
                      Request {selected.endsWith('cancel') ? 'cancellation' : 'void'} of the entire
                      order · {s.number} · {money(s.total)}
                    </strong>
                    <label>
                      Reason
                      <ReasonField
                        category="split"
                        name="reason"
                        required
                        minLength={6}
                        maxLength={500}
                      />
                    </label>
                    <button type="button" onClick={() => pick('')} disabled={busy}>
                      Back
                    </button>
                    <button disabled={busy}>Send request</button>
                  </form>
                )}
                {selected === key + 'move' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send(s, new FormData(e.currentTarget));
                    }}
                  >
                    <select name="staff" aria-label="Assign staff" required defaultValue="">
                      <option value="" disabled>
                        Choose staff
                      </option>
                      {q.data?.operators[s.destination]?.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                    <ReasonField
                      category="split"
                      required
                      name="reason"
                      minLength={5}
                      maxLength={200}
                      placeholder="Reason for assignment"
                    />
                    <button disabled={busy}>Save assignment</button>
                  </form>
                )}
                {selected === key && (
                  <Collection
                    s={s}
                    money={money}
                    policy={q.data!.policy!}
                    submit={(f) => void send(s, f)}
                    busy={busy}
                  />
                )}
              </article>
            );
          })}
      </section>
    </dialog>
  );
}
function Collection({
  s,
  money,
  policy,
  submit,
  busy,
}: {
  s: Sale;
  money: (n: number) => string;
  policy: NonNullable<Ledger['policy']>;
  submit: (f: FormData) => void;
  busy: boolean;
}) {
  const [mode, set] = useState('full'),
    [collector, choose] = useState(s.collectors[0]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      <label>
        Collect at
        <select name="collector" value={collector} onChange={(e) => choose(e.target.value)}>
          {s.collectors.map((o) => (
            <option value={o} key={o}>
              {o === s.source ? s.sourceName : s.outlet}
            </option>
          ))}
        </select>
      </label>
      <label>
        Apply to
        <select name="mode" value={mode} onChange={(e) => set(e.target.value)}>
          <option value="full">Full bill · {money(s.remaining)}</option>
          {policy.portions && s.due > 0 && s.due < s.remaining && (
            <option value="portion">This portion · {money(s.due)}</option>
          )}
          {policy.partial && s.remaining > 1 && (
            <option value="partial">Partial · proportional</option>
          )}
        </select>
      </label>
      {mode === 'partial' && (
        <label>
          Amount
          <input
            name="amount"
            type="number"
            required
            min={0.01}
            max={(s.remaining - 1) / 100}
            step="0.01"
          />
        </label>
      )}
      <label>
        Reference {mode === 'full' ? '(optional)' : ''}
        <input name="ref" required={mode !== 'full'} minLength={4} maxLength={80} />
      </label>
      <label key={mode + collector}>
        <input type="checkbox" name="verified" required /> I verified the{' '}
        {s.method === 'manual_pos' ? 'approved POS receipt' : 'bank credit'} for this amount
      </label>
      <button className="confirm-collection" disabled={busy}>
        {busy ? 'Saving…' : 'Confirm payment'}
      </button>
    </form>
  );
}
