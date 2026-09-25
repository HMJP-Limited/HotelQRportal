'use client';

import { PaymentIntentResponseSchema } from '@hotelqr/contracts';
import type { GuestPropertyContext } from '@hotelqr/contracts';
import { useState } from 'react';
import { guestClient } from '../../lib/guest-client';
import { displayMoney } from '../../lib/display-money';
import { createRequestId } from '../../lib/request-id';

export function PaymentRetry({
  orderId,
  outstandingMinor,
  context,
}: {
  orderId: string;
  outstandingMinor: string;
  context: GuestPropertyContext;
}) {
  const [email, setEmail] = useState('');
  const [amount, setAmount] = useState('');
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
          headers: { 'idempotency-key': createRequestId() },
          body: JSON.stringify({
            orderId,
            email,
            amountMinor: amount ? Math.round(Number(amount) * 100) : undefined,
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
      <p>
        Outstanding balance: <strong>{displayMoney(outstandingMinor, context)}</strong>
      </p>
      <label className="field-label">
        Email for hosted payment
        <input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
      </label>
      <label className="field-label">
        Amount for this payment (leave blank for the full balance)
        <input
          type="number"
          inputMode="decimal"
          min="0.01"
          max={(Number(outstandingMinor) / 100).toFixed(2)}
          step="0.01"
          value={amount}
          onChange={(event) => setAmount(event.currentTarget.value)}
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
