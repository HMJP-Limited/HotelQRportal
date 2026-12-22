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
type Data = {
  deletion?: Deletion;
  options: { action: Action; review: boolean; limit: number | null }[];
  reviews: (Entry & {
    action: Action;
    name: string;
    amountMinor: number;
    payload: { reason: string; from?: string; to?: string; reference?: string };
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
export function TransactionPanel({
  property,
  operator,
  sites,
  close,
  initialNumber = '',
}: Props & { close: () => void; initialNumber?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const cache = useQueryClient();
  const [site, select] = useState(sites[0]!.id),
    [number, lookup] = useState(initialNumber),
    [outcome, show] = useState(''),
    [busy, lock] = useState(false);
  const [action, choose] = useState<Action>();
  const query = useQuery({
    queryKey: ['transactions', operator, site, number],
    queryFn: () => api<Data>(base + site + '?number=' + encodeURIComponent(number)),
    retry: false,
    gcTime: 0,
  });
  const options = query.data?.options.filter((a) => a.action !== 'correction') ?? [],
    o = query.data?.order;
  const option = options.find((a) => a.action === action);
  async function send(path: string, payload: object) {
    if (busy) return;
    lock(true);
    show('');
    try {
      const result = await api<{ pending?: boolean; status?: string }>(base + path, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(payload),
      });
      show(
        result.status === 'deleted'
          ? 'Order ' + number + ' permanently deleted. The audit record was saved.'
          : result.pending || result.status === 'pending'
            ? 'Awaiting a different administrator. Review cancellations and corrections here, and other adjustments in Manager approvals.'
            : 'Transaction status · ' + result.status,
      );
      lookup('');
      choose(undefined);
      await cache.invalidateQueries();
    } catch (e) {
      dialog.current?.scrollTo({ top: 0 });
      show(e instanceof Error ? e.message : 'Check the order before retrying.');
    } finally {
      lock(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="recorded-method transactions-panel"
      aria-label={initialNumber ? 'Manage order' : 'Transactions'}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={close}
    >
      <h2>{initialNumber ? 'Manage order' : 'Transactions'}</h2>
      <p>
        {initialNumber ? sites[0]?.name : 'Use the outlet and full order number.'} All changes
        require a reason and are recorded.
      </p>
      <fieldset disabled={busy}>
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
                  choose(undefined);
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
                choose(undefined);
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
                    choose(undefined);
                  }}
                />
              </label>
              <button className="ops-button">Find order</button>
            </form>
          </>
        )}
        {query.isError && <p role="alert">{query.error.message}</p>}
        {outcome && <p role="status">{outcome}</p>}
        {query.isFetching && <p>Checking permissions…</p>}
        {query.data && !options.length && !query.data.options.length && !query.data.deletion && (
          <p>
            Order adjustments are restricted. Eligible cashiers can correct their own receipts from
            My orders or the summary.
          </p>
        )}
        {o && !options.length && (
          <section>
            <strong>
              {o.number} · {money(o.totalMinor, o.currency)}
            </strong>
            {query.data?.options.some((a) => a.action === 'correction') && (
              <CorrectRecordedPayment propertyId={property} outletId={site} number={o.number} />
            )}
          </section>
        )}
        {o && !!options.length && (
          <section>
            <strong>
              {o.number} · {o.status} · {money(o.totalMinor, o.currency)}
            </strong>
            {query.data?.options.some((a) => a.action === 'correction') && (
              <CorrectRecordedPayment propertyId={property} outletId={site} number={o.number} />
            )}
            <label>
              Adjustment
              <select value={action ?? ''} onChange={(e) => choose(e.target.value as Action)}>
                <option value="">Choose an action</option>
                {options.map((a) => (
                  <option key={a.action} value={a.action}>
                    {labels[a.action]}
                  </option>
                ))}
              </select>
            </label>
            {option && (
              <form
                key={o.id + action}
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
                {option.limit !== null && <small>Limit · {money(option.limit, o.currency)}</small>}
                <label>
                  Reason
                  <input name="reason" required minLength={5} maxLength={200} />
                </label>
                <label>
                  <input type="checkbox" required /> I checked the order and amount
                </label>
                <button className="ops-button">
                  {option.review ? 'Request approval' : labels[option.action]}
                </button>
              </form>
            )}
          </section>
        )}
        {o && query.data?.deletion && (
          <DeleteOrder
            key={o.id + query.data.deletion.version}
            order={o}
            outletId={site}
            preview={query.data.deletion}
            submit={(payload) => void send('delete', payload)}
          />
        )}
        {!initialNumber && !!query.data?.reviews.length && <h3>Waiting for your approval</h3>}
        {!initialNumber &&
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
                {labels[r.action]} · {r.number} · {money(r.amountMinor, r.currency)}
              </strong>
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
                <input name="reason" required minLength={5} maxLength={200} />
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
          <button className="ops-button" onClick={() => void query.refetch()}>
            Refresh
          </button>{' '}
          <button className="ops-button" onClick={close}>
            Close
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
        Delete order…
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
        <input name="reason" required minLength={5} maxLength={200} />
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
