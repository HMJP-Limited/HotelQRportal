import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';

export const methodNames = {
  manual_transfer: 'Bank transfer to the hotel',
  manual_pos: 'Pay by POS terminal',
  cash_on_delivery: 'Cash on delivery',
  card: 'Card payment',
  room_charge: 'Verified room charge',
};
export type Method = keyof typeof methodNames;
export type Receipt = {
  id: string;
  outletId: string;
  number: string;
  dailyNumber?: string;
  totalMinor: number;
  currency: string;
  placedBy: string;
  paymentMethod: Method;
  status: string;
  folioPosted?: boolean;
};
export function PaymentResult({ order }: { order: Receipt }) {
  const [email, setEmail] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = '/api/v1/staff/assisted-orders/' + order.id;
  const status = useQuery({
    queryKey: ['assisted-payment-status', order.id],
    queryFn: () =>
      api<{ status: string; paymentStatus: string | null; folioPosted: boolean }>(
        path + '/payment-status',
      ),
    refetchInterval: (query) =>
      query.state.data?.status === 'cart_pending' ||
      (order.paymentMethod === 'room_charge' && !query.state.data?.folioPosted)
        ? 5000
        : false,
    enabled: ['card', 'room_charge'].includes(order.paymentMethod),
  });
  const stage = status.data?.status ?? order.status;
  const state = status.data?.paymentStatus;
  const awaiting = stage === 'cart_pending';
  async function checkout(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setLink('');
    try {
      const data = await api<{ checkoutUrl: string }>(path + '/card-checkout', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      if (new URL(data.checkoutUrl).protocol !== 'https:') throw Error('Invalid payment link');
      setLink(data.checkoutUrl);
      void status.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open checkout');
      void status.refetch();
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>
        {methodNames[order.paymentMethod]} · Taken by {order.placedBy}
      </p>
      {order.paymentMethod === 'room_charge' && (
        <p>
          {(status.data?.folioPosted ?? order.folioPosted)
            ? 'Posted to the verified room folio.'
            : 'Folio posting is pending.'}
        </p>
      )}
      {order.paymentMethod === 'card' &&
        (awaiting ? (
          <>
            <p>
              {state === 'failed'
                ? 'The last payment attempt failed. Start a new checkout for this order.'
                : 'Awaiting card payment. The kitchen receives the order after the provider confirms payment.'}
            </p>
            {link && state !== 'failed' ? (
              <a
                className="ops-button is-primary"
                href={link}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open secure card checkout
              </a>
            ) : (
              <form className="assisted-editor" onSubmit={checkout}>
                <label>
                  Guest email for the payment provider
                  <input
                    required
                    type="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <button className="ops-button is-primary" disabled={busy}>
                  {busy ? 'Preparing checkout…' : 'Get secure checkout link'}
                </button>
              </form>
            )}
            <button
              className="ops-button"
              disabled={status.isFetching}
              onClick={() => void status.refetch()}
            >
              Refresh payment status
            </button>
          </>
        ) : (
          <p>
            {state === 'captured'
              ? 'Card payment received.'
              : state === 'authorised'
                ? 'Card payment authorised.'
                : 'Order status · ' + stage.replaceAll('_', ' ')}
          </p>
        ))}
      {status.isError && <p role="alert">Payment status could not be refreshed.</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
