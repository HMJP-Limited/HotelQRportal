import { OrderTimes } from './order-times';
import { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';

import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import './paid-reversals.css';
type Portion = {
  sale: string;
  section: string;
  outlet: string;
  amount: number;
  keep: number;
  lines: { qty: number; name: string }[];
};
type Bill = {
  portion?: Portion;
  number: string;
  placed: string;
  amount: number;
  currency: string;
  method: string;
  reference: string | null;
  items: { name: string; quantity: number }[];
};
type Request = {
  id: string;
  at: string;
  staff: string;
  outlet: string;
  state: string;
  decision: string | null;
  reviewedBy: string | null;
  reason: string;
  evidence: string;
  order: Bill;
  replacement: Bill | null;
  canDecide: boolean;
};
function BillDetails({ bill: b, title }: { bill: Bill; title: string }) {
  return (
    <div>
      <strong>
        {title} #{b.number} ·{' '}
        {new Intl.NumberFormat('en-NG', { style: 'currency', currency: b.currency }).format(
          (b.portion?.amount ?? b.amount) / 100,
        )}
      </strong>
      <div>
        <OrderTimes order={{ ...b, placedAt: b.placed }} />{' '}
        {b.method.replace('manual_', '').toUpperCase()} · {b.reference ?? 'No reference'}
      </div>
      {b.portion ? (
        <div>
          <b>
            {b.portion.outlet} · {b.portion.section}
          </b>{' '}
          · {b.portion.lines.map((l) => l.qty + ' × ' + l.name).join(', ')}
          <br />
          Keep {b.currency} {(b.portion.keep / 100).toFixed(2)} paid
        </div>
      ) : (
        b.items.map((i) => i.quantity + ' × ' + i.name).join(', ')
      )}
    </div>
  );
}
export function PaidReversals({
  property,
  order,
  onSuccess,
}: {
  property: string;
  order?: {
    id: string;
    paymentState?: string | null;
    status: string;
    paymentMethod: string;
    outletId: string;
    totalMinor: number;
    financialRevision?: number;
    currency: string;
    number: string;
  };
  onSuccess: (msg: string) => void;
}) {
  const user = currentUser();
  const owner = user?.roles.some(
    (r) =>
      [
        'group_admin',
        'property_admin',
        'manager',
        'hotel_manager',
        'director',
        'accountant',
      ].includes(r.role) &&
      !(user.supervisor && ['manager', 'hotel_manager'].includes(r.role)) &&
      (!order || !r.outletId || r.outletId === order.outletId) &&
      r.propertyId === property,
  );
  const allowed =
    owner ||
    user?.grants?.some(
      (g) =>
        g.propertyId === property &&
        (!order || !g.outletId || g.outletId === order.outletId) &&
        (g.tasks.includes('orders.reverse_request') ||
          (!order && g.tasks.includes('orders.reverse_approve'))),
    );
  const manual = !order || ['manual_pos', 'manual_transfer'].includes(order.paymentMethod);
  const key = useRef('');
  const path = '/api/v1/staff/transactions/paid-reversals/' + property;
  const client = useQueryClient();
  const [open, show] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const completed = manual && order?.status === 'completed';
  const [kind, choose] = useState(completed ? 'entry_error' : 'duplicate');
  const [sale, selectSale] = useState('');
  const choices = useQuery({
    queryKey: ['completed-choices', property, order?.id, user?.id],
    enabled: !!allowed && completed && open,
    queryFn: () => api<Portion[]>(path + '/' + order!.id),
  });
  const canDirect =
    completed &&
    order?.paymentMethod === 'manual_pos' &&
    user?.roles.some(
      (r) =>
        ['director', 'group_admin'].includes(r.role) && !r.outletId && r.propertyId === property,
    );
  const selected = choices.data?.find((x) => x.sale === sale);
  const queue = useQuery({
    queryKey: ['reversals', property, user?.id],
    enabled: !!allowed && !order,
    refetchInterval: 12000,
    queryFn: () => api<Request[]>(path),
  });
  const save = useMutation({
    mutationFn: (body: object) =>
      api<{ state: string; amountVoided?: number; amountRetained?: number }>(
        manual ? path : '/api/v1/staff/transactions/paid-void',
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      ),
    onSuccess: (result) => {
      show(false);
      void client.invalidateQueries();
      onSuccess(
        order &&
          result.state === 'voided' &&
          result.amountRetained !== undefined &&
          result.amountVoided !== undefined
          ? 'Voided ' +
              order.currency +
              ' ' +
              (result.amountVoided / 100).toFixed(2) +
              ' on ' +
              order.number +
              '. Retained ' +
              order.currency +
              ' ' +
              (result.amountRetained / 100).toFixed(2) +
              '.'
          : order
            ? 'Reversal sent for independent approval.'
            : 'Reversal ' + result.state + '.',
      );
    },
  });
  useEffect(() => {
    if (open) {
      const d = ref.current!;
      d.showModal();
      return () => d.close();
    }
  }, [open]);
  if (
    !allowed ||
    (order &&
      (order.paymentState !== 'paid' ||
        order.financialRevision == null ||
        order.totalMinor <= 0 ||
        order.paymentMethod === 'owner_internal' ||
        (manual
          ? order.status !== 'placed' && !(completed && order.paymentMethod === 'manual_pos')
          : !owner || order.paymentMethod.startsWith('manual_'))))
  )
    return null;
  const count = queue.data?.filter((r) => r.canDecide).length;
  const title =
    completed && manual ? 'Void completed portion' : order ? 'Void paid order' : 'Paid reversals';
  return (
    <>
      <button
        className="ops-button register-button"
        type="button"
        onClick={() => {
          key.current = crypto.randomUUID();
          selectSale('');
          save.reset();
          show(true);
          if (!order) void queue.refetch();
        }}
      >
        {title}
        {count ? ' (' + count + ')' : ''}
      </button>
      {open &&
        createPortal(
          <dialog
            aria-label={title}
            className="paid-review"
            ref={ref}
            onCancel={(e) => {
              e.preventDefault();
              if (!save.isPending) show(false);
            }}
          >
            <header>
              <strong>{title}</strong>
              <button
                className="ops-button"
                type="button"
                disabled={save.isPending}
                onClick={() => show(false)}
              >
                Close
              </button>
            </header>
            {manual && (
              <p>
                Use only for manual payment errors. Completed portions retain inventory history. No
                refund is issued.
              </p>
            )}
            {save.error && <p role="alert">{save.error.message}</p>}
            {order && !manual ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate({
                    id: order.id,
                    amount: order.totalMinor,
                    revision: order.financialRevision,
                    key: key.current,
                    reason: new FormData(e.currentTarget).get('reason'),
                  });
                }}
              >
                <strong>
                  #{order.number} · {order.currency} {(order.totalMinor / 100).toFixed(2)}
                </strong>
                <p>
                  This requests a full void and reversal of the payment. A different administrator
                  must approve it. Check the original payment before proceeding.
                </p>
                <label>
                  Reason
                  <textarea name="reason" required minLength={5} maxLength={240} />
                </label>
                <button className="ops-button" disabled={save.isPending}>
                  Request void and refund
                </button>
              </form>
            ) : order ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const direct =
                    canDirect &&
                    (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'direct';
                  if (
                    direct &&
                    (!selected ||
                      !window.confirm(
                        'Void ' +
                          order.currency +
                          ' ' +
                          (selected.amount / 100).toFixed(2) +
                          ' for ' +
                          selected.outlet +
                          ' on ' +
                          order.number +
                          '? Keep ' +
                          order.currency +
                          ' ' +
                          (selected.keep / 100).toFixed(2) +
                          '. No refund will be issued.',
                      ))
                  )
                    return;
                  save.mutate({
                    action: 'request',
                    ...(direct && { direct: true }),
                    order: order.id,
                    amount: order.totalMinor,
                    revision: order.financialRevision,
                    kind,
                    ...(completed &&
                      selected && { portion: { sale: selected.sale, amount: selected.amount } }),
                    ...(kind === 'duplicate' && { replacement: f.get('replacement') }),
                    reason: f.get('reason'),
                    evidence: f.get('evidence'),
                    noFunds: f.has('noFunds'),
                  });
                }}
              >
                <strong>
                  {completed ? 'Original bill' : 'Reverse'} #{order.number} · {order.currency}{' '}
                  {(order.totalMinor / 100).toFixed(2)}
                </strong>
                {completed ? (
                  <>
                    {choices.error && <p role="alert">{choices.error.message}</p>}
                    {choices.data?.length === 0 && <p>No eligible completed portions.</p>}
                    <label>
                      Portion to void
                      <select value={sale} required onChange={(e) => selectSale(e.target.value)}>
                        <option value="">Choose a portion</option>
                        {choices.data?.map((x) => (
                          <option key={x.sale} value={x.sale}>
                            {x.outlet} · {x.section} · {order.currency}{' '}
                            {(x.amount / 100).toFixed(2)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selected && (
                      <p>
                        {selected.lines.map((l) => l.qty + ' × ' + l.name).join(', ')}
                        <br />
                        Keep {order.currency} {(selected.keep / 100).toFixed(2)} paid
                      </p>
                    )}
                  </>
                ) : (
                  <label>
                    Correction type
                    <select value={kind} onChange={(e) => choose(e.target.value)}>
                      <option value="duplicate">Duplicate payment entry</option>
                      <option value="entry_error">Recorded in error</option>
                    </select>
                  </label>
                )}
                {kind === 'duplicate' && (
                  <label>
                    Full order number to keep
                    <input name="replacement" required maxLength={80} />
                  </label>
                )}
                <label>
                  Reason
                  <textarea name="reason" required minLength={5} maxLength={240} />
                </label>
                <label>
                  Settlement evidence
                  <textarea
                    name="evidence"
                    placeholder="Terminal reference and reconciliation findings. Omit card and PIN details."
                    required
                    minLength={8}
                    maxLength={400}
                  />
                </label>
                <label>
                  <input type="checkbox" name="noFunds" required />{' '}
                  {completed
                    ? 'No funds were received for the selected portion.'
                    : 'No separate funds were received or goods supplied for this entry.'}
                </label>
                <button
                  className="ops-button"
                  disabled={save.isPending || (completed && !selected)}
                >
                  Submit for approval
                </button>
                {canDirect && (
                  <button
                    type="submit"
                    value="direct"
                    className="ops-button"
                    disabled={save.isPending || !selected || choices.isFetching}
                  >
                    Direct void with MFA
                  </button>
                )}
              </form>
            ) : (
              <>
                <strong>Pending and last 30 days of decisions</strong>
                {queue.error ? (
                  <p role="alert">{queue.error.message}</p>
                ) : !queue.data ? (
                  'Loading…'
                ) : !queue.data.length ? (
                  'No requests.'
                ) : (
                  queue.data.map((r) => (
                    <article key={r.id}>
                      <strong>
                        {r.state.toUpperCase()} · {r.outlet} · {r.staff} ·{' '}
                        {new Date(r.at).toLocaleString()}
                      </strong>
                      <BillDetails title="Reverse" bill={r.order} />
                      {r.replacement && <BillDetails title="Keep" bill={r.replacement} />}
                      <div>Reason — {r.reason}</div>
                      <div>Evidence — {r.evidence}</div>
                      {r.decision && (
                        <div>
                          {r.reviewedBy} · {r.decision}
                        </div>
                      )}
                      {r.canDecide && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const f = new FormData(e.currentTarget);
                            save.mutate({
                              id: r.id,
                              reason: f.get('reason'),
                              action: 'approve',
                              verified: f.has('verified'),
                            });
                          }}
                        >
                          <label>
                            Decision reason
                            <textarea required minLength={5} maxLength={240} name="reason" />
                          </label>
                          <label>
                            <input type="checkbox" name="verified" required /> I independently
                            verified the settlement and order details.
                          </label>
                          <div>
                            <button
                              className="ops-button"
                              type="button"
                              disabled={save.isPending}
                              onClick={(e) => {
                                const f = e.currentTarget.form!;
                                const reason = f.querySelector('textarea')!;
                                if (reason.reportValidity())
                                  save.mutate({ action: 'reject', id: r.id, reason: reason.value });
                              }}
                            >
                              Reject
                            </button>{' '}
                            <button
                              className="ops-button"
                              type="submit"
                              value="approve"
                              disabled={save.isPending}
                            >
                              Approve reversal
                            </button>
                          </div>
                        </form>
                      )}
                    </article>
                  ))
                )}
              </>
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
