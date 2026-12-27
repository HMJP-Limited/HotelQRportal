import { ReasonField } from '@hotelqr/report-ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { createRequestId } from '../../lib/request-id.js';
import { human, money, type AdjustmentInput, type LiveOrder, type ManagerAction } from './types.js';
export function ManagerDialog({
  title,
  subtitle,
  children,
  close,
  busy,
  drawer = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  close: () => void;
  busy: boolean;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`manager-dialog${drawer ? ' is-drawer' : ''}`}
      aria-labelledby={id}
      onClose={close}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <header>
        <div>
          {subtitle && <span>{subtitle}</span>}
          <h2 id={id}>{title}</h2>
        </div>
        <button
          className="manager-icon-button"
          aria-label="Close management dialog"
          disabled={busy}
          onClick={() => ref.current?.close()}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="manager-dialog-body">{children}</div>
    </dialog>
  );
}
export function AdjustmentForm({
  order,
  orders,
  disabled,
  busy,
  submit,
  close,
}: {
  order?: LiveOrder;
  orders: LiveOrder[];
  disabled: boolean;
  busy: boolean;
  submit: (input: AdjustmentInput) => Promise<ManagerAction>;
  close: () => void;
}) {
  const [orderId, setOrderId] = useState(order?.id ?? ''),
    [action, setAction] = useState<'refund' | 'void' | 'comp'>(
      order?.status === 'placed' ? 'void' : 'refund',
    ),
    [amount, setAmount] = useState(''),
    [currency, setCurrency] = useState(''),
    [reason, setReason] = useState(''),
    [review, setReview] = useState(''),
    [error, setError] = useState('');
  const chosen = order ?? orders.find((o) => o.id === orderId.trim()),
    fullOnly = chosen?.paymentMethod === 'room_charge',
    code = chosen?.currency ?? currency.toUpperCase(),
    minor = amount && !fullOnly ? Math.round(Number(amount) * 100) : undefined;
  const validAmount =
    !amount ||
    fullOnly ||
    (/^\d+(\.\d{1,2})?$/.test(amount) &&
      Number.isSafeInteger(minor) &&
      minor! > 0 &&
      (!chosen || minor! <= chosen.totalMinor));
  const signature = JSON.stringify([
    orderId.trim(),
    action,
    fullOnly ? '' : amount,
    code,
    reason.trim(),
    chosen?.status,
    chosen?.totalMinor,
  ]);
  const keys = useRef({ signature: '', key: '' });
  return (
    <form
      className="manager-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setError('');
        if (disabled || !validAmount || review !== signature || reason.trim().length < 3) return;
        const payload = {
            orderId: orderId.trim(),
            action,
            reason: reason.trim(),
            ...(minor === undefined ? {} : { amountMinor: minor }),
          },
          fingerprint = JSON.stringify(payload);
        if (keys.current.signature !== fingerprint)
          keys.current = { signature: fingerprint, key: createRequestId() };
        try {
          const result = await submit({ ...payload, idempotencyKey: keys.current.key });
          if (['pending', 'approved', 'executing', 'completed'].includes(result.status)) close();
          else
            setError(
              `Request status: ${human(result.status)}. Review the adjustment history before creating another request.`,
            );
        } catch (error) {
          setError(error instanceof Error ? error.message : 'The request could not be saved.');
        }
      }}
    >
      {chosen && (
        <div className="manager-review">
          <strong>Order #{chosen.number}</strong>
          <p>
            {human(chosen.status)} · {money(chosen.totalMinor, chosen.currency)} ·{' '}
            {human(chosen.paymentMethod)}
          </p>
        </div>
      )}
      <label>
        Order ID
        <input
          required
          autoFocus={!order}
          readOnly={Boolean(order)}
          pattern={
            order
              ? undefined
              : '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
          }
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
        />
      </label>
      {!chosen && (
        <p className="manager-muted">
          Use the order ID from the original record or receipt. Verify the order and its currency
          before requesting an adjustment.
        </p>
      )}
      <label>
        Adjustment type
        <select value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
          <option value="refund">Refund</option>
          <option value="void">Void</option>
          <option value="comp">Comp</option>
        </select>
      </label>
      <label>
        Amount{code ? ` (${code})` : ' in original order currency'} — optional
        <input
          type="text"
          inputMode="decimal"
          value={fullOnly ? '' : amount}
          disabled={fullOnly}
          placeholder="Leave blank for the full order amount"
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      {fullOnly && <p className="manager-muted">Room charges require a full reversal.</p>}
      {!validAmount && (
        <p className="manager-feedback is-error" role="alert">
          Enter a positive amount with up to two decimal places, within the original order total.
        </p>
      )}
      {!chosen && amount && (
        <label>
          Original order currency
          <input
            required
            minLength={3}
            maxLength={3}
            pattern="[A-Z]{3}"
            value={currency.toUpperCase()}
            placeholder="For example, NGN"
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          />
        </label>
      )}
      <label>
        Reason
        <ReasonField
          category="order"
          required
          minLength={3}
          maxLength={500}
          value={reason}
          onValueChange={(reasonText) => setReason(reasonText)}
        />
      </label>
      <label className="manager-check">
        <input
          type="checkbox"
          required
          checked={review === signature}
          onChange={(e) => setReview(e.target.checked ? signature : '')}
        />
        I checked the order, adjustment, amount and currency against the original record.
      </label>
      <p className="manager-muted">
        Requests follow the hotel’s approval and identity-verification rules. A pending request
        remains subject to independent review.
      </p>
      {error && (
        <p className="manager-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button type="button" className="manager-button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className="manager-button is-primary"
          disabled={
            disabled ||
            !validAmount ||
            reason.trim().length < 3 ||
            review !== signature ||
            (!chosen && Boolean(amount) && !/^[A-Z]{3}$/.test(code))
          }
        >
          Submit adjustment
        </button>
      </footer>
    </form>
  );
}
export function DecisionForm({
  request,
  decision,
  disabled,
  busy,
  submit,
  close,
}: {
  request: ManagerAction;
  decision: 'approve' | 'reject';
  disabled: boolean;
  busy: boolean;
  submit: (reason: string) => Promise<unknown>;
  close: () => void;
}) {
  const [reason, setReason] = useState(''),
    [review, setReview] = useState(''),
    [error, setError] = useState(''),
    key = JSON.stringify([
      request.id,
      request.action,
      request.amountMinor,
      request.reason,
      request.status,
      request.order.currency,
    ]);
  return (
    <form
      className="manager-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || request.status !== 'pending' || review !== key || reason.trim().length < 3)
          return;
        setError('');
        try {
          await submit(reason.trim());
          close();
        } catch (error) {
          setError(error instanceof Error ? error.message : 'The decision could not be saved.');
        }
      }}
    >
      <div className="manager-review">
        <strong>
          Order #{request.order.number} · {human(request.action)}
        </strong>
        <p>{money(request.amountMinor, request.order.currency)}</p>
        <p>{request.reason}</p>
      </div>
      {request.status !== 'pending' && (
        <p className="manager-feedback is-warning" role="status">
          This request is no longer pending. Review its current status before continuing.
        </p>
      )}
      <label>
        Review reason
        <ReasonField
          category="order"
          autoFocus
          required
          minLength={3}
          maxLength={500}
          value={reason}
          onValueChange={(reasonText) => setReason(reasonText)}
        />
      </label>
      <label className="manager-check">
        <input
          type="checkbox"
          checked={review === key}
          onChange={(e) => setReview(e.target.checked ? key : '')}
        />
        I reviewed this request and its amount.
      </label>
      {error && (
        <p className="manager-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button type="button" className="manager-button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className={`manager-button ${decision === 'reject' ? 'is-danger' : 'is-primary'}`}
          disabled={
            disabled || request.status !== 'pending' || review !== key || reason.trim().length < 3
          }
        >
          {decision === 'approve' ? 'Approve request' : 'Reject request'}
        </button>
      </footer>
    </form>
  );
}
