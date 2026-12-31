import { ReasonField } from '@hotelqr/report-ui';
import { BadgePercent, ReceiptText, RefreshCw, Trash2, X } from 'lucide-react';
import { paymentLabels } from './payment-filter.js';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { CorrectRecordedPayment } from './till/recorded-method.js';
import './transactions.css';

const labels = {
  cancel: 'Cancel unpaid ticket',
  void: 'Full void',
  partial_void: 'Partial void',
  refund: 'Refund',
  comp: 'Complimentary order',
  correction: 'Correct payment method',
  discount: 'Apply discount',
};
type Action = keyof typeof labels;
type Entry = { id: string; number: string; currency: string };
type Deletion = {
  version: string;
  payment: boolean;
  collectedMinor: number;
  method: keyof typeof paymentLabels;
  blocked: string | null;
};
type VoidLine = {
  id: string;
  name: string;
  qty: number;
  code: string;
  outlet: string;
  staff: string | null;
  amount: number;
};
type VoidOffer = {
  eligible: boolean;
  lines: VoidLine[];
  orderRevision: number;
  remaining: number;
  assign: { id: string; amount: number } | null;
  canAssign: boolean;
};
type Data = {
  voidOffer?: VoidOffer;
  deletion?: Deletion;
  discount?: {
    subtotalMinor: number;
    maximumMinor: number;
    current?: { kind: 'fixed' | 'percent'; value: number; amountMinor: number } | null;
  } | null;
  options: { action: Action; review: boolean; limit: number | null }[];
  reviews: (Entry & {
    action: Action;
    name: string;
    amountMinor: number;
    payload: {
      selected?: VoidLine[];
      amountMinor?: number;
      reason: string;
      from?: string;
      to?: string;
      reference?: string;
    };
  })[];
  order?: Entry & { financialRevision: number; totalMinor: number; status: string };
};
const base = '/api/v1/staff/transactions/';
const money = (n: number, c: string) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: c }).format(n / 100);
type Props = { sites: { id: string; name: string }[]; property: string; operator: string };
export function Transactions(props: Props) {
  const [open, set] = useState(false);
  if (!props.sites.length) return null;
  return (
    <>
      <button className="ops-button" onClick={() => set(true)}>
        Transactions
      </button>
      {open && <TransactionPanel {...props} close={() => set(false)} />}
    </>
  );
}
export function OrderTransactionButton({
  site,
  property,
  operator,
  number,
  disabled,
  onSaved,
  correctDiscount,
}: {
  site: Props['sites'][number];
  property: string;
  operator: string;
  number: string;
  disabled?: boolean;
  onSaved?: (status: string) => void;
  correctDiscount?: boolean;
}) {
  const [open, set] = useState(false);
  const permissions = useQuery({
    queryKey: ['transaction-actions', operator, site.id, correctDiscount ? number : ''],
    queryFn: () =>
      api<Data>(base + site.id + (correctDiscount ? '?number=' + encodeURIComponent(number) : '')),
    staleTime: 60000,
    retry: false,
  });
  if (
    correctDiscount
      ? !permissions.data?.discount?.current
      : !permissions.data?.options.some((item) => item.action !== 'correction')
  )
    return null;
  return (
    <>
      <button className="ops-button" type="button" disabled={disabled} onClick={() => set(true)}>
        {correctDiscount ? (
          <>
            <BadgePercent size={16} aria-hidden /> Correct discount
          </>
        ) : (
          <>
            <ReceiptText size={16} aria-hidden /> Manage order
          </>
        )}
      </button>
      {open && (
        <TransactionPanel
          operator={operator}
          property={property}
          sites={[site]}
          initialNumber={number}
          onlyAction={correctDiscount ? 'discount' : undefined}
          close={() => set(false)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function DiscountForm({
  order,
  terms,
  submit,
  busy,
}: {
  order: NonNullable<Data['order']>;
  terms: NonNullable<Data['discount']>;
  submit: (body: object) => void;
  busy: boolean;
}) {
  const [kind, setKind] = useState<'fixed' | 'percent' | 'remove'>(terms.current?.kind ?? 'fixed');
  const [entry, setEntry] = useState(terms.current ? (terms.current.value / 100).toFixed(2) : '');
  const removing = kind === 'remove';
  const startingBalance = order.totalMinor + (terms.current?.amountMinor ?? 0);
  const value = /^\d+(?:\.\d{1,2})?$/.test(entry) ? Math.round(Number(entry) * 100) : 0;
  const amount = removing
    ? 0
    : kind === 'fixed'
      ? value
      : Math.round((terms.subtotalMinor * value) / 10000);
  const valid = removing
    ? !!terms.current
    : value > 0 &&
      (kind === 'fixed' || value <= 10000) &&
      amount > 0 &&
      amount <= terms.maximumMinor;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid)
          submit({
            orderId: order.id,
            revision: order.financialRevision,
            kind,
            value: removing ? 0 : value,
            reason: new FormData(e.currentTarget).get('reason'),
          });
      }}
    >
      {terms.current && (
        <p>
          Current discount <strong>{money(terms.current.amountMinor, order.currency)}</strong>
        </p>
      )}
      <label>
        Discount type
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as typeof kind);
            setEntry('');
          }}
        >
          <option value="fixed">Fixed amount</option>
          <option value="percent">Percentage of item subtotal</option>
          {terms.current && <option value="remove">Remove discount</option>}
        </select>
      </label>
      {!removing && (
        <label>
          {kind === 'fixed' ? 'Discount amount (' + order.currency + ')' : 'Discount (%)'}
          <input
            type="number"
            required
            min=".01"
            step=".01"
            max={kind === 'fixed' ? terms.maximumMinor / 100 : 100}
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
          />
        </label>
      )}
      <small>
        Item subtotal {money(terms.subtotalMinor, order.currency)} · Maximum discount{' '}
        {money(terms.maximumMinor, order.currency)}
      </small>
      {valid && <strong>New balance due {money(startingBalance - amount, order.currency)}</strong>}
      <label>
        Reason
        <ReasonField category="discount" name="reason" required minLength={5} maxLength={200} />
      </label>
      <button className="ops-button is-primary" disabled={busy || !valid}>
        {removing
          ? 'Remove discount'
          : terms.current
            ? 'Save discount correction'
            : 'Apply discount'}
      </button>
    </form>
  );
}

export function TransactionPanel({
  property,
  operator,
  sites,
  close,
  initialNumber = '',
  initialAction,
  onlyAction,
  onSaved,
}: Props & {
  close: () => void;
  initialNumber?: string;
  initialAction?: Action;
  onlyAction?: Action;
  onSaved?: (status: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const cache = useQueryClient();
  const [site, select] = useState(sites[0]!.id),
    [number, lookup] = useState(initialNumber),
    [outcome, show] = useState(''),
    [error, fail] = useState(''),
    [busy, lock] = useState(false);
  const [action, choose] = useState<Action | undefined>(onlyAction ?? initialAction);
  const query = useQuery({
    queryKey: ['transactions', operator, site, number],
    queryFn: () => api<Data>(base + site + '?number=' + encodeURIComponent(number)),
    retry: false,
    gcTime: 0,
  });
  const options =
      query.data?.options.filter((a) =>
        onlyAction ? a.action === onlyAction : a.action !== 'correction',
      ) ?? [],
    o = query.data?.order;
  const option = options.find((a) => a.action === action);
  async function send(path: string, payload: object) {
    if (busy) return;
    lock(true);
    show('');
    fail('');
    try {
      const result = await api<{ pending?: boolean; status?: string }>(base + path, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(payload),
      });
      show(
        result.status === 'assigned'
          ? 'Earlier void assigned to the selected items. The bill balance is unchanged.'
          : result.status === 'partial_void'
            ? 'Items voided. The remaining items are still on the bill.'
            : result.status === 'voided'
              ? 'Full bill voided. No sales or balances remain.'
              : result.status === 'discounted'
                ? 'Discount saved. Use the updated balance for payment.'
                : result.status === 'discount_removed'
                  ? 'Discount removed. Use the updated balance for payment.'
                  : result.status === 'deleted'
                    ? 'Order ' + number + ' permanently deleted. The audit record was saved.'
                    : result.pending || result.status === 'pending'
                      ? 'Awaiting a different administrator. Review cancellations and corrections here, and other adjustments in Manager approvals.'
                      : 'Transaction status · ' + result.status,
      );
      lookup(initialNumber && result.status !== 'deleted' ? initialNumber : '');
      choose(onlyAction);
      await cache.invalidateQueries();
      if (result.status) onSaved?.(result.status);
    } catch (e) {
      dialog.current?.scrollTo({ top: 0 });
      fail(e instanceof Error ? e.message : 'Check the order before retrying.');
    } finally {
      lock(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="recorded-method transactions-panel"
      aria-label={onlyAction ? labels[onlyAction] : initialNumber ? 'Manage order' : 'Transactions'}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <header className="transactions-header">
        <span className="transactions-mark">
          <ReceiptText size={22} aria-hidden />
        </span>
        <div>
          <h2>
            {onlyAction ? labels[onlyAction] : initialNumber ? 'Manage order' : 'Transactions'}
          </h2>
          <p>
            {initialNumber
              ? `#${initialNumber} · ${sites[0]?.name}`
              : 'Find a bill by outlet and order number.'}
          </p>
        </div>
        <button
          type="button"
          className="ops-button transactions-close"
          aria-label="Close"
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          <X size={17} aria-hidden />
        </button>
      </header>
      <fieldset className="transactions-content" disabled={busy}>
        {!initialNumber && (
          <>
            <label>
              Service outlet
              <select
                value={site}
                onChange={(e) => {
                  select(e.target.value);
                  lookup('');
                  show('');
                  fail('');
                  choose(onlyAction);
                }}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <form
              key={site}
              onSubmit={(e) => {
                e.preventDefault();
                lookup(String(new FormData(e.currentTarget).get('number')).trim());
                show('');
                fail('');
                choose(onlyAction);
              }}
            >
              <label>
                Order number
                <input
                  name="number"
                  required
                  maxLength={80}
                  onChange={() => {
                    lookup('');
                    show('');
                    fail('');
                    choose(onlyAction);
                  }}
                />
              </label>
              <button className="ops-button">Find order</button>
            </form>
          </>
        )}
        {query.isError && <p role="alert">{query.error.message}</p>}
        {error && <p role="alert">{error}</p>}
        {outcome && <p role="status">{outcome}</p>}
        {query.isFetching && <p>Checking permissions…</p>}
        {query.data && !options.length && !query.data.options.length && !query.data.deletion && (
          <p>
            Order adjustments are restricted. Eligible cashiers can correct their own receipts from
            My orders or the summary.
          </p>
        )}
        {o && (
          <section className="transactions-order" aria-label="Order summary">
            <div className="transactions-order-summary">
              <div>
                <span>Order status</span>
                <strong>{o.status.replaceAll('_', ' ')}</strong>
              </div>
              <div>
                <span>Order total</span>
                <strong>{money(o.totalMinor, o.currency)}</strong>
              </div>
            </div>
            {!initialNumber && <strong>#{o.number}</strong>}
            {!onlyAction && query.data?.options.some((item) => item.action === 'correction') && (
              <CorrectRecordedPayment
                propertyId={property}
                outletId={site}
                number={o.number}
                buttonLabel="Correct payment method"
              />
            )}
          </section>
        )}
        {onlyAction === 'discount' && o && !option && (
          <p role="status">
            No discount is available for this order. Check its balance and payment status.
          </p>
        )}
        {o && !!options.length && (
          <section className="transactions-adjustment">
            <h3>Adjust order</h3>
            {!onlyAction && (
              <label>
                Adjustment
                <select value={action ?? ''} onChange={(e) => choose(e.target.value as Action)}>
                  <option value="">Choose an action</option>
                  {options.map((item) => (
                    <option key={item.action} value={item.action}>
                      {item.action === 'discount' && query.data?.discount?.current
                        ? 'Correct discount'
                        : item.action === 'partial_void' && query.data?.voidOffer?.assign
                          ? 'Partial void · Assign earlier void'
                          : labels[item.action]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {option?.action === 'discount' && query.data?.discount && (
              <DiscountForm
                key={o.id + o.financialRevision}
                order={o}
                terms={query.data.discount}
                busy={busy}
                submit={(body) => void send('discount', body)}
              />
            )}
            {option &&
            (option.action === 'partial_void' || option.action === 'void') &&
            query.data?.voidOffer ? (
              <VoidItems
                key={o.id + action + query.data.voidOffer.orderRevision}
                order={o}
                option={option}
                offer={query.data.voidOffer}
                busy={busy}
                submit={(body) => void send('item-void', body)}
              />
            ) : (
              option &&
              option.action !== 'discount' && (
                <form
                  key={o.id + action + o.financialRevision}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void send('request', {
                      orderId: o.id,
                      revision: o.financialRevision,
                      action,
                      amountMinor:
                        action === 'partial_void'
                          ? Math.round(Number(f.get('amount')) * 100)
                          : o.totalMinor,
                      reason: f.get('reason'),
                    });
                  }}
                >
                  {action === 'partial_void' && (
                    <label>
                      Amount ({o.currency})
                      <input
                        type="number"
                        min=".01"
                        step=".01"
                        max={(o.totalMinor - 1) / 100}
                        name="amount"
                        required
                      />
                    </label>
                  )}
                  {option.limit !== null && (
                    <small>Limit · {money(option.limit, o.currency)}</small>
                  )}
                  <label>
                    Reason
                    <ReasonField
                      category="order"
                      name="reason"
                      required
                      minLength={5}
                      maxLength={200}
                    />
                  </label>
                  <label className="verify">
                    <input type="checkbox" required /> I checked the order and amount
                  </label>
                  <button className="ops-button is-primary">
                    {option.review ? 'Request approval' : labels[option.action]}
                  </button>
                </form>
              )
            )}
          </section>
        )}
        {!onlyAction && o && query.data?.deletion && (
          <DeleteOrder
            key={o.id + query.data.deletion.version}
            order={o}
            outletId={site}
            preview={query.data.deletion}
            submit={(payload) => void send('delete', payload)}
          />
        )}
        {!onlyAction && !initialNumber && !!query.data?.reviews.length && (
          <h3>Waiting for your approval</h3>
        )}
        {!onlyAction &&
          !initialNumber &&
          query.data?.reviews.map((r) => (
            <form
              key={r.id}
              onSubmit={(e) => {
                e.preventDefault();
                void send('review/' + r.id, {
                  reason: new FormData(e.currentTarget).get('reason'),
                  approve:
                    (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'yes',
                });
              }}
            >
              <strong>
                {labels[r.action]} · {r.number} ·{' '}
                {money(r.payload.amountMinor ?? r.amountMinor, r.currency)}
              </strong>
              {r.payload.selected?.map((l, i) => (
                <small key={i}>
                  {l.outlet} · {l.code} · {l.qty} × {l.name} · {money(l.amount, r.currency)}
                </small>
              ))}
              {r.payload.to && (
                <span>
                  {r.payload.from} → {r.payload.to} · {r.payload.reference}
                </span>
              )}
              <span>
                {r.name} · {r.payload.reason}
              </span>
              <label>
                Review reason
                <ReasonField
                  category="review"
                  name="reason"
                  required
                  minLength={5}
                  maxLength={200}
                />
              </label>
              <div>
                <button value="no" className="ops-button">
                  Reject
                </button>{' '}
                <button value="yes" className="ops-button">
                  Approve and apply
                </button>
              </div>
            </form>
          ))}
        <footer>
          <button
            type="button"
            className="ops-button"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={15} aria-hidden /> Refresh
          </button>
          <button type="button" className="ops-button" onClick={() => dialog.current?.close()}>
            Done
          </button>
        </footer>
      </fieldset>
    </dialog>
  );
}

function DeleteOrder({
  order,
  outletId,
  preview,
  submit,
}: {
  order: NonNullable<Data['order']>;
  outletId: string;
  preview: Deletion;
  submit: (payload: object) => void;
}) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState('');
  if (preview.blocked) return <p>Deletion unavailable. {preview.blocked}</p>;
  if (!open)
    return (
      <button type="button" className="delete-order-start" onClick={() => setOpen(true)}>
        <Trash2 size={16} aria-hidden /> Delete order…
      </button>
    );
  return (
    <form
      className="delete-order-confirm"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        if (number.trim() !== order.number) return;
        submit({
          orderId: order.id,
          outletId,
          number: number.trim(),
          version: preview.version,
          reason: fields.get('reason'),
          confirmPermanent: fields.has('permanent'),
          acknowledgePayment: fields.has('payment'),
        });
      }}
    >
      <strong>Permanently delete {order.number}?</strong>
      <span>
        This deletes the order, receipt and payment records and changes sales totals. The audit
        record remains. Reserved stock is released. Stock already used stays deducted.
      </span>
      {preview.payment && (
        <>
          <strong>
            Payment recorded · {money(preview.collectedMinor, order.currency)} net ·{' '}
            {paymentLabels[preview.method] ?? preview.method}
          </strong>
          <label className="verify">
            <input type="checkbox" required name="payment" />I understand this will not refund the
            guest or reverse a bank or cash payment.
          </label>
        </>
      )}
      <label>
        Reason for deletion
        <ReasonField category="deletion" name="reason" required minLength={5} maxLength={200} />
      </label>
      <label>
        Type {order.number} to confirm
        <input
          autoComplete="off"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          required
          maxLength={80}
        />
      </label>
      <label className="verify">
        <input type="checkbox" required name="permanent" />I understand deletion cannot be undone.
      </label>
      <button
        type="submit"
        className="delete-order-final"
        disabled={number.trim() !== order.number}
      >
        Permanently delete order
      </button>
      <button
        type="button"
        onClick={() => {
          setNumber('');
          setOpen(false);
        }}
      >
        Keep order
      </button>
    </form>
  );
}

function VoidItems({
  order,
  option,
  offer,
  busy,
  submit,
}: {
  order: NonNullable<Data['order']>;
  option: Data['options'][number];
  offer: VoidOffer;
  busy: boolean;
  submit: (body: object) => void;
}) {
  const [picked, setPicked] = useState<Record<string, number>>({});
  const full = option.action === 'void';
  const { lines, remaining, assign } = offer;
  const fmt = (v: number) => money(v, order.currency);
  if (!offer.eligible)
    return (
      <p role="status">
        Item voids require an open, unpaid bill with waiting items. Review adjustments, protected
        bills or collected payments with Finance.
      </p>
    );
  if (assign && (!offer.canAssign || full))
    return (
      <p role="status">
        This bill has an earlier void of {fmt(assign.amount)}. A Super Admin must assign it to the
        original items using Partial void before further changes.
      </p>
    );
  const qty = (l: VoidLine) => (full ? l.qty : (picked[l.id] ?? 0));
  const value = (l: VoidLine) => Math.round((l.amount * qty(l)) / l.qty);
  const selected = lines.filter((l) => qty(l) > 0);
  const amount = selected.reduce((n, l) => n + value(l), 0);
  const all = lines.every((l) => qty(l) === l.qty);
  const valid =
    amount > 0 &&
    full === all &&
    (!assign || amount === assign.amount) &&
    (option.limit === null || amount <= option.limit) &&
    lines.every((l) => Number.isInteger(qty(l)) && qty(l) >= 0 && qty(l) <= l.qty);
  const selection = selected.map((l) => ({ id: l.id, qty: qty(l) }));
  const codes = [...new Set(lines.map((l) => l.code))];
  return (
    <form
      className="void-selection"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || busy) return;
        const form = new FormData(e.currentTarget);
        submit({
          orderId: order.id,
          revision: order.financialRevision,
          orderRevision: offer.orderRevision,
          action: option.action,
          amountMinor: amount,
          items: selection,
          assign: assign?.id,
          reason: form.get('reason'),
        });
      }}
    >
      <div>
        <strong>
          {full ? 'Void the whole bill' : assign ? 'Assign earlier void' : 'Choose items to void'}
        </strong>
        <p>
          {full
            ? 'This removes every remaining item from all staff and outlet sales. History is kept.'
            : assign
              ? 'Match the existing ' +
                fmt(assign.amount) +
                ' credit exactly. No new credit will be issued.'
              : 'Choose a complete portion or enter how many units to remove. Unselected items stay on the bill.'}
        </p>
      </div>
      {codes.map((code) => {
        const group = lines.filter((l) => l.code === code),
          first = group[0]!;
        const complete = group.every((l) => qty(l) === l.qty);
        return (
          <section className="void-group" key={code}>
            <header>
              <span>
                <strong>{first.outlet}</strong>
                <small>
                  {code}
                  {first.staff ? ' · ' + first.staff : ''}
                </small>
              </span>
              {!full && (
                <button
                  type="button"
                  className="ops-button"
                  aria-pressed={complete}
                  onClick={() =>
                    setPicked((p) => ({
                      ...p,
                      ...Object.fromEntries(group.map((l) => [l.id, complete ? 0 : l.qty])),
                    }))
                  }
                >
                  {complete ? 'Clear portion' : 'Select portion'}
                </button>
              )}
            </header>
            {group.map((l) => (
              <div key={l.id} className="void-row">
                <label>
                  <input
                    type="checkbox"
                    checked={qty(l) > 0}
                    disabled={full}
                    onChange={(e) => setPicked({ ...picked, [l.id]: e.target.checked ? l.qty : 0 })}
                  />
                  <span>
                    {l.name}
                    <small>
                      {l.qty} on bill · {fmt(l.amount)}
                    </small>
                  </span>
                </label>
                <input
                  type="number"
                  min="0"
                  max={l.qty}
                  step="1"
                  disabled={full}
                  aria-label={'Void quantity for ' + l.name + ' · ' + code}
                  value={qty(l) || ''}
                  placeholder="0"
                  onChange={(e) => setPicked({ ...picked, [l.id]: Number(e.target.value) })}
                />
                <b>{fmt(value(l))}</b>
              </div>
            ))}
            <footer>
              Remaining for {first.outlet}{' '}
              <b>{fmt(group.reduce((n, l) => n + l.amount - value(l), 0))}</b>
            </footer>
          </section>
        );
      })}
      <div className="void-preview" aria-live="polite">
        <span>
          {assign ? 'Assigned' : 'Void amount'} <b>{fmt(amount)}</b>
        </span>
        <span>
          Bill after void <b>{fmt(remaining - (assign ? 0 : amount))}</b>
        </span>
        {all && !full && <small>Use Full void to remove every item.</small>}
        {option.limit !== null && <small>Limit · {fmt(option.limit)}</small>}
      </div>
      <label>
        Reason
        <ReasonField category="voidOrder" name="reason" required minLength={5} maxLength={200} />
      </label>
      <label className="verify">
        <input type="checkbox" key={JSON.stringify(selection)} required /> I checked the items,
        quantities and outlet balances
      </label>
      <button type="submit" disabled={busy || !valid} className="ops-button is-primary">
        {assign
          ? 'Assign earlier void'
          : option.review
            ? 'Request approval'
            : full
              ? 'Confirm full void'
              : 'Void selected items'}
      </button>
    </form>
  );
}
