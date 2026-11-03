'use client';

import type {
  CartResponse,
  GuestPropertyContext,
  PaymentMethod,
  PlaceOrderResponse,
} from '@hotelqr/contracts';
import { PaymentIntentResponseSchema, PlaceOrderResponseSchema } from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { GuestClientError, guestClient } from '../lib/guest-client';
import { displayMoney, rateDisclosure } from '../lib/display-money';
import { createRequestId } from '../lib/request-id';

export function CheckoutForm({
  cart,
  context,
}: {
  cart: CartResponse;
  context: GuestPropertyContext;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [roomNumber, setRoomNumber] = useState('');
  const [guestName, setGuestName] = useState('');
  const [business, setBusiness] = useState(false);
  const [buyerKind, setBuyerKind] = useState<'b2b' | 'b2g'>('b2b');
  const [buyerTin, setBuyerTin] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [splitPayment, setSplitPayment] = useState(false);
  const [firstPaymentAmount, setFirstPaymentAmount] = useState('');
  const [useLoyalty, setUseLoyalty] = useState(false);
  const [memberCode, setMemberCode] = useState('');
  const [loyaltyPin, setLoyaltyPin] = useState('');
  const [redeemPoints, setRedeemPoints] = useState('');
  const [schedule, setSchedule] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [acknowledgedItems, setAcknowledgedItems] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const orderKey = useRef<string | null>(null);

  const warningItems = cart.items.filter((item) => item.allergenConflictWarnings.length > 0);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (warningItems.some((item) => !acknowledgedItems.includes(item.id))) {
      setError('Confirm every allergen warning again at checkout.');
      return;
    }
    setBusy(true);
    orderKey.current ??= createRequestId();
    try {
      const placed = PlaceOrderResponseSchema.parse(
        await guestClient<PlaceOrderResponse>('orders', {
          method: 'POST',
          headers: { 'idempotency-key': orderKey.current },
          body: JSON.stringify({
            cartId: cart.cartId,
            paymentMethod: method,
            scheduledFor: schedule && scheduledFor ? new Date(scheduledFor).toISOString() : null,
            allergenAcknowledgements: acknowledgedItems,
            buyer: business ? { tin: buyerTin, name: buyerName, kind: buyerKind } : null,
            roomCharge: method === 'room_charge' ? { roomNumber, guestName } : null,
            notify: {
              smsOptIn,
              phone: smsOptIn ? phone : null,
              consentVersion: 'guest-checkout-v1',
            },
            loyalty: useLoyalty
              ? {
                  memberCode,
                  pin: loyaltyPin,
                  redeemPoints: Number(redeemPoints),
                }
              : null,
          }),
        }),
      );
      sessionStorage.setItem('hotelqr-payment-order', placed.order.id);
      localStorage.setItem('hotelqr.lastOrder', placed.order.id);
      if (method === 'card') {
        if (placed.payment?.outstandingMinor === '0') {
          router.push(`/orders/${placed.order.id}`);
          router.refresh();
          return;
        }
        const intent = PaymentIntentResponseSchema.parse(
          await guestClient('payments/intent', {
            method: 'POST',
            headers: { 'idempotency-key': createRequestId() },
            body: JSON.stringify({
              orderId: placed.order.id,
              email,
              amountMinor: splitPayment ? Math.round(Number(firstPaymentAmount) * 100) : undefined,
              channels: ['card', 'bank', 'ussd', 'bank_transfer'],
            }),
          }),
        );
        window.location.assign(intent.checkoutUrl);
        return;
      }
      router.push(`/orders/${placed.order.id}`);
      router.refresh();
    } catch (caught) {
      if (caught instanceof GuestClientError && caught.status < 500) orderKey.current = null;
      setError(caught instanceof Error ? caught.message : 'Checkout could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="commerce-form checkout-form" onSubmit={submit}>
      {warningItems.length > 0 ? (
        <fieldset className="allergen-confirmation">
          <legend>Final allergen acknowledgement</legend>
          {warningItems.map((item) => (
            <label key={item.id}>
              <input
                type="checkbox"
                checked={acknowledgedItems.includes(item.id)}
                onChange={(event) =>
                  setAcknowledgedItems((current) =>
                    event.currentTarget.checked
                      ? [...current, item.id]
                      : current.filter((value) => value !== item.id),
                  )
                }
              />
              {item.name}: {item.allergenConflictWarnings.join(', ')}
            </label>
          ))}
        </fieldset>
      ) : null}

      <fieldset className="payment-options">
        <legend>How would you like to pay?</legend>
        {(
          [
            ['card', 'Card, USSD or bank transfer'],
            ['room_charge', 'Charge to my room'],
            ['cash_on_delivery', 'Cash on delivery'],
          ] as const
        ).map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="payment"
              value={value}
              checked={method === value}
              onChange={() => setMethod(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>

      {method === 'card' ? (
        <div className="field-grid">
          <label className="field-label field-grid__wide">
            Email for the hosted payment
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.currentTarget.value)}
            />
          </label>
          <label className="check-row field-grid__wide">
            <input
              type="checkbox"
              checked={splitPayment}
              onChange={(event) => setSplitPayment(event.currentTarget.checked)}
            />
            Split this payment across cards or bank methods
          </label>
          {splitPayment ? (
            <label className="field-label field-grid__wide">
              Amount for the first payment
              <input
                type="number"
                inputMode="decimal"
                min="0.01"
                max={((Number(cart.totals.total) - 1) / 100).toFixed(2)}
                step="0.01"
                required
                value={firstPaymentAmount}
                onChange={(event) => setFirstPaymentAmount(event.currentTarget.value)}
              />
              <small>
                The order reaches the kitchen only after all payment parts are verified.
              </small>
            </label>
          ) : null}
        </div>
      ) : null}
      {method === 'room_charge' ? (
        <div className="field-grid">
          <label className="field-label">
            Room number
            <input
              required
              value={roomNumber}
              onChange={(event) => setRoomNumber(event.currentTarget.value)}
            />
          </label>
          <label className="field-label">
            Guest name on the room
            <input
              required
              value={guestName}
              onChange={(event) => setGuestName(event.currentTarget.value)}
            />
          </label>
        </div>
      ) : null}

      <details className="checkout-extras">
        <summary>Schedule delivery, loyalty points &amp; billing options</summary>
        <div className="checkout-extras__body">
          <label className="check-row">
            <input
              type="checkbox"
              checked={schedule}
              onChange={(event) => setSchedule(event.currentTarget.checked)}
            />
            Schedule delivery for later
          </label>
          {schedule ? (
            <label className="field-label">
              Delivery date and time
              <input
                type="datetime-local"
                required
                value={scheduledFor}
                onChange={(event) => setScheduledFor(event.currentTarget.value)}
              />
              <small>Available up to 30 days ahead and subject to that daypart&apos;s menu.</small>
            </label>
          ) : null}

          <label className="check-row">
            <input
              type="checkbox"
              checked={useLoyalty}
              onChange={(event) => setUseLoyalty(event.currentTarget.checked)}
            />
            Redeem loyalty points
          </label>
          {useLoyalty ? (
            <div className="field-grid">
              <label className="field-label">
                Membership code
                <input
                  required
                  autoComplete="off"
                  value={memberCode}
                  onChange={(event) => setMemberCode(event.currentTarget.value.toUpperCase())}
                />
              </label>
              <label className="field-label">
                Loyalty PIN
                <input
                  required
                  type="password"
                  autoComplete="off"
                  minLength={6}
                  value={loyaltyPin}
                  onChange={(event) => setLoyaltyPin(event.currentTarget.value)}
                />
              </label>
              <label className="field-label field-grid__wide">
                Points to redeem
                <input
                  required
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={redeemPoints}
                  onChange={(event) => setRedeemPoints(event.currentTarget.value)}
                />
                <small>Points are verified and reserved only when you place the order.</small>
              </label>
            </div>
          ) : null}

          <label className="check-row">
            <input
              type="checkbox"
              checked={business}
              onChange={(event) => setBusiness(event.currentTarget.checked)}
            />
            Bill a company or government entity
          </label>
          {business ? (
            <div className="field-grid">
              <label className="field-label">
                Buyer type
                <select
                  value={buyerKind}
                  onChange={(event) => setBuyerKind(event.currentTarget.value as 'b2b' | 'b2g')}
                >
                  <option value="b2b">Business</option>
                  <option value="b2g">Government</option>
                </select>
              </label>
              <label className="field-label">
                Buyer TIN
                <input
                  required
                  value={buyerTin}
                  onChange={(event) => setBuyerTin(event.currentTarget.value)}
                />
              </label>
              <label className="field-label field-grid__wide">
                Legal buyer name
                <input
                  required
                  value={buyerName}
                  onChange={(event) => setBuyerName(event.currentTarget.value)}
                />
              </label>
            </div>
          ) : null}

          <label className="check-row">
            <input
              type="checkbox"
              checked={smsOptIn}
              onChange={(event) => setSmsOptIn(event.currentTarget.checked)}
            />
            Send order updates by SMS (optional)
          </label>
          {smsOptIn ? (
            <label className="field-label">
              Mobile number, including country code
              <input
                required
                pattern="\+\d{6,15}"
                placeholder="+234…"
                value={phone}
                onChange={(event) => setPhone(event.currentTarget.value)}
              />
            </label>
          ) : null}
        </div>
      </details>

      <div className="checkout-total">
        <span>Total</span>
        <strong>{displayMoney(cart.totals.total, context)}</strong>
      </div>
      {rateDisclosure(context) ? (
        <p className="currency-disclosure">{rateDisclosure(context)}</p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="primary-button primary-button--wide" disabled={busy} type="submit">
        {busy ? 'Placing order…' : method === 'card' ? 'Continue to secure payment' : 'Place order'}
      </button>
      <p className="privacy-copy">
        Payment details stay with the selected payment provider. Your email is relayed and not
        stored. SMS is opt-in and can be withdrawn.
      </p>
    </form>
  );
}
