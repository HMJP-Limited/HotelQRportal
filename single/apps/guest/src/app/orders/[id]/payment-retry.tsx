'use client';

import { PaymentIntentResponseSchema } from '@hotelqr/contracts';
import { useState } from 'react';
import { guestClient } from '../../lib/guest-client';

export function PaymentRetry({ orderId }: { orderId: string }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function pay(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = PaymentIntentResponseSchema.parse(
        await guestClient('payments/intent', {
          method: 'POST',
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify({
            orderId,
            email,
            channels: ['card', 'bank', 'ussd', 'bank_transfer'],
          }),
        }),
      );
      sessionStorage.setItem('hotelqr-payment-order', orderId);
      window.location.assign(result.checkoutUrl);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Payment could not be started.');
      setBusy(false);
    }
  }
  return (
    <form className="payment-retry" onSubmit={pay}>
      <p>Your order is reserved but has not reached the kitchen. Complete payment to place it.</p>
      <label className="field-label">
        Email for hosted payment
        <input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="primary-button primary-button--wide" disabled={busy}>
        {busy ? 'Opening payment…' : 'Pay securely'}
      </button>
    </form>
  );
}
