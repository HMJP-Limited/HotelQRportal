import { CreditCard } from 'lucide-react';
import { ChangeReason } from '../change-reason.js';
import { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import './recorded-method.css';

type Selection = { outletId: string; number: string; propertyId: string };
const methods = { manual_pos: 'POS terminal', manual_transfer: 'Bank transfer' };
type Payment = {
  number: string;
  destination: string;
  currency: string;
  amountMinor: number;
  paymentId: string;
  revision: number;
  method: keyof typeof methods;
  reference: string;
  review: boolean;
  paidAt: string;
};
export function CorrectRecordedPayment(props: Selection & { buttonLabel?: string }) {
  const [open, setOpen] = useState(false);
  const actor = currentUser();
  if (
    !actor?.roles.some(
      (r) =>
        r.propertyId === props.propertyId &&
        (!r.outletId || r.outletId === props.outletId) &&
        ['cashier', 'manager', 'property_admin', 'group_admin'].includes(r.role),
    )
  )
    return null;
  return (
    <>
      <button
        type="button"
        className="ops-button"
        aria-label={props.buttonLabel ?? 'Correct method'}
        title={'Correct payment method for ' + props.number}
        onClick={() => setOpen(true)}
      >
        {props.buttonLabel ?? <CreditCard size={18} aria-hidden="true" />}
      </button>
      {open && (
        <Editor
          key={props.outletId + props.number}
          {...props}
          actorId={actor.id}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
function Editor({
  number,
  outletId,
  actorId,
  close,
}: Selection & { actorId: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [busy, lock] = useState(false);
  const [error, fail] = useState('');
  const [saved, done] = useState('');
  const url =
    '/api/v1/staff/outlets/' +
    outletId +
    '/manual-payments/recorded-method?number=' +
    encodeURIComponent(number);
  const query = useQuery({
    queryKey: ['correct-receipt', actorId, url],
    queryFn: () => api<Payment>(url),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const bill = query.data;
  const to = bill?.method === 'manual_pos' ? 'manual_transfer' : 'manual_pos';
  return createPortal(
    <dialog
      ref={ref}
      className="recorded-method"
      aria-label="Correct recorded payment"
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={close}
    >
      <h2>Correct recorded payment</h2>
      <p>
        {number} {bill?.destination && ' · ' + bill.destination}
      </p>
      {saved ? (
        <p role="status">{saved}</p>
      ) : query.isError ? (
        <p role="alert">{query.error.message}</p>
      ) : !bill ? (
        <p>Checking payment…</p>
      ) : (
        <form
          key={bill.revision}
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || error) return;
            const data = new FormData(e.currentTarget);
            if (!data.get('reason')) return;
            lock(true);
            try {
              const result = await api<{ pending: boolean }>(url, {
                method: 'POST',
                body: JSON.stringify({
                  paymentId: bill.paymentId,
                  revision: bill.revision,
                  from: bill.method,
                  to,
                  reference: data.get('reference'),
                  reason: data.get('reason'),
                  verified: data.has('verified'),
                }),
              });
              done(
                result.pending
                  ? 'Submitted for independent review. The receipt is unchanged.'
                  : 'Payment corrected to ' +
                      methods[to] +
                      '. The original amount and time are unchanged.',
              );
            } catch (err) {
              fail(
                (err instanceof Error ? err.message : 'Could not confirm the change.') +
                  ' Close and check the payment before retrying.',
              );
            } finally {
              await Promise.all(
                [
                  'personal-orders',
                  'management-orders',
                  'transactions',
                  'payment-method',
                  'manual-bills',
                  'cashier-till',
                  'breakfast',
                  '/api/v1/staff/pos-summary',
                  'assisted-payment-status',
                ].map((key) => cache.invalidateQueries({ queryKey: [key] })),
              );
              lock(false);
            }
          }}
        >
          <strong>
            {new Intl.NumberFormat('en-NG', { style: 'currency', currency: bill.currency }).format(
              bill.amountMinor / 100,
            )}{' '}
            · {methods[bill.method]} → {methods[to]}
          </strong>
          <span>Current reference · {bill.reference}</span>
          <label>
            Verified {to === 'manual_pos' ? 'POS' : 'bank transfer'} reference
            <input
              name="reference"
              required
              autoComplete="off"
              minLength={4}
              maxLength={80}
              pattern={'[A-Za-z0-9][A-Za-z0-9.\\/_\\-]+'}
              disabled={busy}
            />
          </label>
          <ChangeReason kind="recorded" disabled={busy} />
          <label className="verify">
            <input name="verified" type="checkbox" required disabled={busy} />I verified the{' '}
            {to === 'manual_pos' ? 'terminal approval' : 'bank credit'} and amount. This correction
            does not collect or refund money.
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="ops-button is-primary" disabled={busy || !!error}>
            {busy
              ? 'Saving…'
              : bill.review
                ? 'Request approval'
                : to === 'manual_pos'
                  ? 'Correct to POS'
                  : 'Correct to bank transfer'}
          </button>
        </form>
      )}
      <button className="ops-button" disabled={busy} onClick={() => ref.current?.close()}>
        Close
      </button>
    </dialog>,
    document.body,
  );
}
