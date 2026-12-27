'use client';
import { CheckoutSummary } from './order-summary';
import { useGuestOrderSounds } from '../components/guest-order-sounds';
import { GuestPageAction } from '../components/guest-action-layout';

import { checkoutMetric } from '../lib/order-metrics';
import { guestText, journeyError } from '../lib/journey-copy';
import type {
  CartResponse,
  GuestPropertyContext,
  PaymentMethod,
  PlaceOrderResponse,
} from '@hotelqr/contracts';
import {
  defaultCheckoutMethods,
  checkoutLabels,
  PaymentIntentResponseSchema,
  PlaceOrderResponseSchema,
} from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { menuTagLabel } from '../lib/guest-copy';
import { GuestClientError, guestClient } from '../lib/guest-client';
import { ManualPayment } from '../components/manual-payment';
import { GuestLocation } from '../components/guest-location';
import { chargeMoney, displayMoney, rateDisclosure } from '../lib/display-money';
import { createRequestId } from '../lib/request-id';

export function CheckoutForm({
  options,
  cart: original,
  context,
  summary,
}: {
  options?: { methods: string[]; mode: string };
  cart: CartResponse;
  context: GuestPropertyContext;
  summary: ReactNode;
}) {
  const formId = useId();
  const [count, setCount] = useState('1');
  const basis = original.serviceChargeBasis;
  const unit = basis?.type === 'fixed' ? basis.unit : undefined;
  const valid = !unit || /^[1-9][0-9]?$/.test(count);
  const units = valid ? Number(count) : 1;
  const additional = unit && basis?.type === 'fixed' ? (units - 1) * Number(basis.minor) : 0;
  const cart = additional
    ? {
        ...original,
        totals: {
          ...original.totals,
          serviceCharge: String(Number(original.totals.serviceCharge) + additional),
          total: String(Number(original.totals.total) + additional),
        },
      }
    : original;

  const t = guestText(context.locale);
  const router = useRouter();
  type Choice = PaymentMethod | 'transfer' | 'ussd';
  const labels = { ...checkoutLabels, transfer: 'Bank transfer', ussd: 'USSD · GTBank' };
  const methods = (
    (options?.methods ?? context.checkoutMethods ?? defaultCheckoutMethods) as Choice[]
  ).filter((m) => m !== 'room_charge' || context.location?.type === 'room');
  const [method, setMethod] = useState<Choice>(
    methods.includes('transfer')
      ? 'transfer'
      : methods.includes('manual_pos')
        ? 'manual_pos'
        : (methods[0] ?? 'card'),
  );
  const direct = method === 'transfer' || method === 'ussd' ? method : undefined;
  const rail: PaymentMethod = method === 'transfer' || method === 'ussd' ? 'card' : method;
  const needsEmail = method === 'ussd' || (method === 'transfer' && options?.mode === 'instant');
  const [roomNumber, setRoomNumber] = useState('');
  const [guestName, setGuestName] = useState('');
  const [business, setBusiness] = useState(false);
  const [buyerKind, setBuyerKind] = useState<'b2b' | 'b2g'>('b2b');
  const [buyerTin, setBuyerTin] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const sound = useGuestOrderSounds();
  const [withSound, setWithSound] = useState(false);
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
  const paymentKey = useRef<string | null>(null);
  const [orderUncertain, setOrderUncertain] = useState(false),
    [paymentEditable, setPaymentEditable] = useState(true);
  const orderKey = useRef<string | null>(null),
    inFlight = useRef(false),
    placedOrder = useRef<PlaceOrderResponse | null>(null);
  const [pendingOrder, setPendingOrder] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) {
      errorRef.current?.focus();
      errorRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [error]);

  const warningItems =
    context.allergensEnabled === false
      ? []
      : cart.items.filter((item) => item.allergenConflictWarnings.length > 0);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || inFlight.current || !methods.includes(method)) return;
    setError('');
    if (!placedOrder.current && warningItems.some((item) => !acknowledgedItems.includes(item.id))) {
      setError(t('Confirm every allergen warning again at checkout.'));
      return;
    }
    if (
      splitPayment &&
      (!/^\d+(?:\.\d{1,2})?$/.test(firstPaymentAmount) ||
        !Number.isSafeInteger(Math.round(Number(firstPaymentAmount) * 100)) ||
        Number(firstPaymentAmount) <= 0 ||
        Math.round(Number(firstPaymentAmount) * 100) >= Number(cart.totals.total))
    ) {
      setError(
        t(
          'Enter a first payment greater than zero and less than the order total, using the charge currency.',
        ),
      );
      return;
    }
    const notifyHere = withSound && rail !== 'card';
    if (notifyHere) sound.prepare();
    checkoutMetric(cart.cartId, 'checkout_submitted', rail);
    inFlight.current = true;
    setBusy(true);
    orderKey.current ??= createRequestId();
    let navigating = false;
    try {
      let placed = placedOrder.current;
      if (!placed) {
        placed = PlaceOrderResponseSchema.parse(
          await guestClient<PlaceOrderResponse>('orders', {
            method: 'POST',
            headers: { 'idempotency-key': orderKey.current },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              cartId: cart.cartId,
              expectedPromotionId: cart.promotion?.id ?? null,
              ...(unit ? { serviceUnits: units } : {}),
              expectedTotalMinor: Number(cart.totals.total),
              paymentMethod: rail,
              directChannel: direct,
              scheduledFor: schedule && scheduledFor ? new Date(scheduledFor).toISOString() : null,
              allergenAcknowledgements: context.allergensEnabled === false ? [] : acknowledgedItems,
              buyer: business ? { tin: buyerTin, name: buyerName, kind: buyerKind } : null,
              roomCharge: method === 'room_charge' ? { roomNumber, guestName } : null,
              notify: {
                smsOptIn,
                phone: smsOptIn ? phone : null,
                consentVersion: 'guest-checkout-v1',
              },
              loyalty: useLoyalty
                ? { memberCode, pin: loyaltyPin, redeemPoints: Number(redeemPoints) }
                : null,
            }),
          }),
        );
        checkoutMetric(cart.cartId, 'order_saved', rail);
        placedOrder.current = placed;
        setPendingOrder(placed.order.id);
        try {
          sessionStorage.setItem('hotelqr-payment-order', placed.order.id);
          localStorage.setItem('hotelqr.lastOrder', placed.order.id);
        } catch {
          /* Browser storage is optional. */
        }
      }
      if (direct && placed.payment?.outstandingMinor !== '0') {
        try {
          await guestClient('payments/direct/' + placed.order.id, {
            method: 'POST',
            body: JSON.stringify({ channel: direct, email: needsEmail ? email : undefined }),
          });
        } catch {
          /* Resume using the same order. A lost response must never create a second order. */
        }
      }
      if (method === 'card' && placed.payment?.outstandingMinor !== '0') {
        setPaymentEditable(false);
        const intent = PaymentIntentResponseSchema.parse(
          await guestClient('payments/intent', {
            method: 'POST',
            headers: { 'idempotency-key': (paymentKey.current ??= createRequestId()) },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              orderId: placed.order.id,
              email,
              amountMinor: splitPayment ? Math.round(Number(firstPaymentAmount) * 100) : undefined,
              channels: ['card', 'bank', 'ussd', 'bank_transfer'],
            }),
          }),
        );
        const target = new URL(intent.checkoutUrl);
        if (target.protocol !== 'https:') throw Error('Unsafe payment URL');
        navigating = true;
        window.location.assign(target.toString());
        return;
      }
      navigating = true;
      if (notifyHere)
        sound.confirm({
          id: placed.order.id,
          revision: placed.order.revision,
          status: placed.status,
        });
      router.push(`/orders/${placed.order.id}`);
      router.refresh();
    } catch (caught) {
      if (caught instanceof GuestClientError && caught.code === 'TOTAL_CHANGED') router.refresh();
      if (
        caught instanceof GuestClientError &&
        caught.status < 500 &&
        caught.code !== 'REQUEST_FAILED' &&
        !caught.code.startsWith('IDEMPOTENCY_')
      ) {
        if (!placedOrder.current) {
          orderKey.current = null;
          setOrderUncertain(false);
        } else {
          paymentKey.current = null;
          setPaymentEditable(true);
        }
      } else if (!placedOrder.current) setOrderUncertain(true);
      setError(
        caught instanceof GuestClientError
          ? journeyError(context.locale, caught)
          : placedOrder.current
            ? t(
                'Your order is saved, but payment could not be started. Retry payment or open the saved order.',
              )
            : t(
                'We could not confirm the checkout response. Retry with the same request, or check your order history.',
              ),
      );
    } finally {
      if (!navigating) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <form
      id={formId}
      className="commerce-form checkout-form guest-checkout-form"
      onSubmit={submit}
      aria-busy={busy}
    >
      <div className="guest-checkout-fields">
        <fieldset className="checkout-lock" disabled={busy || !!pendingOrder || orderUncertain}>
          {warningItems.length > 0 ? (
            <fieldset className="allergen-confirmation">
              <legend>{t('Final allergen acknowledgement')}</legend>
              {warningItems.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={acknowledgedItems.includes(item.id)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setAcknowledgedItems((current) =>
                        checked
                          ? [...current, item.id]
                          : current.filter((value) => value !== item.id),
                      );
                    }}
                  />
                  {item.name}:{' '}
                  {item.allergenConflictWarnings
                    .map((tag) => menuTagLabel(tag, context.locale))
                    .join(' · ')}
                </label>
              ))}
            </fieldset>
          ) : null}

          <fieldset className="payment-options">
            <legend>
              <span className="checkout-step">01</span> {t('How would you like to pay?')}{' '}
            </legend>
            {!methods.length && (
              <p role="status">{t('Payments are unavailable. Please contact hotel staff.')}</p>
            )}
            {methods.map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="payment"
                  value={value}
                  checked={method === value}
                  onChange={() => {
                    setMethod(value);
                    setSplitPayment(false);
                  }}
                />
                {t(labels[value])}
              </label>
            ))}
          </fieldset>

          {(method === 'manual_transfer' || method === 'manual_pos') && (
            <ManualPayment
              method={method}
              context={context}
              amount={cart.totals.total}
              beforePoints={useLoyalty}
              account={context.transferAccount}
              collection={context.posCollection}
            />
          )}
          {needsEmail && (
            <label className="field-label">
              Email for payment confirmation
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.currentTarget.value)}
              />
            </label>
          )}
          {methods.includes('card') && method === 'card' ? (
            <div className="field-grid">
              <label className="field-label field-grid__wide">
                {t('Email for the hosted payment')}{' '}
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
                {t('Split this payment across cards or bank methods')}{' '}
              </label>
              {splitPayment ? (
                <label className="field-label field-grid__wide">
                  {t('Amount for the first payment')} ({context.baseCurrency})
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    max={(Math.min(100_000_000, Number(cart.totals.total) - 1) / 100).toFixed(2)}
                    step="0.01"
                    required
                    value={firstPaymentAmount}
                    onChange={(event) => setFirstPaymentAmount(event.currentTarget.value)}
                  />
                  <small>
                    {t(
                      'The order reaches the kitchen only after all payment parts are verified.',
                    )}{' '}
                  </small>
                </label>
              ) : null}
            </div>
          ) : null}
          {method === 'room_charge' ? (
            <div className="field-grid">
              <label className="field-label">
                {t('Room number')}{' '}
                <input
                  required
                  value={roomNumber}
                  onChange={(event) => setRoomNumber(event.currentTarget.value)}
                />
              </label>
              <label className="field-label">
                {t('Guest name on the room')}{' '}
                <input
                  required
                  value={guestName}
                  onChange={(event) => setGuestName(event.currentTarget.value)}
                />
              </label>
            </div>
          ) : null}

          <section className="checkout-extras">
            <h2>
              <span className="checkout-step">02</span> {t('Delivery & billing')}{' '}
            </h2>
            <div className="checkout-extras__body">
              <section className="checkout-option-block">
                {' '}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={schedule}
                    onChange={(event) => setSchedule(event.currentTarget.checked)}
                  />
                  {t('Schedule delivery for later')}{' '}
                </label>
                {schedule ? (
                  <label className="field-label">
                    {t('Delivery date and time')}{' '}
                    <input
                      type="datetime-local"
                      required
                      value={scheduledFor}
                      onChange={(event) => setScheduledFor(event.currentTarget.value)}
                    />
                    <small>
                      {t("Available up to 30 days ahead and subject to that daypart's menu.")}{' '}
                    </small>
                  </label>
                ) : null}
              </section>
              <section className="checkout-option-block">
                {' '}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={useLoyalty}
                    onChange={(event) => setUseLoyalty(event.currentTarget.checked)}
                  />
                  {t('Redeem loyalty points')}{' '}
                </label>
                {useLoyalty ? (
                  <div className="field-grid">
                    <label className="field-label">
                      {t('Membership code')}{' '}
                      <input
                        required
                        autoComplete="off"
                        value={memberCode}
                        onChange={(event) => setMemberCode(event.currentTarget.value.toUpperCase())}
                      />
                    </label>
                    <label className="field-label">
                      {t('Loyalty PIN')}{' '}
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
                      {t('Points to redeem')}{' '}
                      <input
                        required
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        value={redeemPoints}
                        onChange={(event) => setRedeemPoints(event.currentTarget.value)}
                      />
                      <small>
                        {t('Points are verified and reserved only when you place the order.')}
                      </small>
                    </label>
                  </div>
                ) : null}
              </section>
              <section className="checkout-option-block">
                {' '}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={business}
                    onChange={(event) => setBusiness(event.currentTarget.checked)}
                  />
                  {t('Bill a company or government entity')}{' '}
                </label>
                {business ? (
                  <div className="field-grid">
                    <label className="field-label">
                      {t('Buyer type')}{' '}
                      <select
                        value={buyerKind}
                        onChange={(event) =>
                          setBuyerKind(event.currentTarget.value as 'b2b' | 'b2g')
                        }
                      >
                        <option value="b2b">{t('Business')}</option>
                        <option value="b2g">{t('Government')}</option>
                      </select>
                    </label>
                    <label className="field-label">
                      {t('Buyer TIN')}{' '}
                      <input
                        required
                        value={buyerTin}
                        onChange={(event) => setBuyerTin(event.currentTarget.value)}
                      />
                    </label>
                    <label className="field-label field-grid__wide">
                      {t('Legal buyer name')}{' '}
                      <input
                        required
                        value={buyerName}
                        onChange={(event) => setBuyerName(event.currentTarget.value)}
                      />
                    </label>
                  </div>
                ) : null}
              </section>
              <section className="checkout-option-block">
                {' '}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={smsOptIn}
                    onChange={(event) => setSmsOptIn(event.currentTarget.checked)}
                  />
                  {t('Send order updates by SMS (optional)')}{' '}
                </label>
                {smsOptIn ? (
                  <label className="field-label">
                    {t('Mobile number, including country code')}{' '}
                    <input
                      required
                      pattern="\+\d{6,15}"
                      placeholder="+234…"
                      value={phone}
                      onChange={(event) => setPhone(event.currentTarget.value)}
                    />
                  </label>
                ) : null}
              </section>{' '}
            </div>
          </section>
        </fieldset>
        {pendingOrder && method === 'card' && (
          <label className="field-label">
            {t('Email for payment retry')}{' '}
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.currentTarget.value)}
              disabled={busy || !paymentEditable}
            />
          </label>
        )}
      </div>
      <aside className="guest-checkout-review">
        {unit && basis?.type === 'fixed' ? (
          <>
            <label className="field-label">
              {context.locale === 'ar'
                ? unit === 'person'
                  ? 'عدد الأشخاص'
                  : 'عدد الصواني'
                : unit === 'person'
                  ? 'Number of people'
                  : 'Number of trays'}{' '}
              · {displayMoney(basis.minor, context)} × {valid ? count : '—'}
              <input
                type="number"
                min={1}
                max={99}
                step={1}
                required
                form={formId}
                inputMode="numeric"
                value={count}
                disabled={busy || !!pendingOrder}
                onChange={(e) => setCount(e.currentTarget.value)}
              />
              {!valid && <span role="alert">1–99</span>}
            </label>
            <CheckoutSummary cart={cart} context={context} />
          </>
        ) : (
          summary
        )}

        <div className="order-destination">
          <strong>{context.outletName ?? context.propertyName}</strong>
          <GuestLocation context={context} />
          <span>{methods.includes(method) && t(labels[method])}</span>
        </div>
        <div className="checkout-total">
          <span>{t('Order total')}</span>
          <strong>{displayMoney(cart.totals.total, context)}</strong>
        </div>
        {rateDisclosure(context) ? (
          <p className="currency-disclosure">{rateDisclosure(context)}</p>
        ) : null}
        {method !== 'card' && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={withSound}
              disabled={busy || !!pendingOrder}
              onChange={(event) => setWithSound(event.currentTarget.checked)}
            />
            {t('Play a sound for confirmation and status updates while this page is open')}
          </label>
        )}
        {error ? (
          <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>
            {error}
            {pendingOrder && <Link href={`/orders/${pendingOrder}`}>{t('Open saved order')}</Link>}
          </div>
        ) : null}
        <GuestPageAction language={context.locale} label={t('Review & confirm')}>
          <div className="checkout-submit-panel">
            <button
              className="primary-button primary-button--wide"
              disabled={!valid || busy || !methods.includes(method)}
              type="submit"
              form={formId}
            >
              {busy
                ? pendingOrder
                  ? t('Starting payment…')
                  : t('Confirming your order…')
                : pendingOrder
                  ? t('Retry secure payment')
                  : method === 'card'
                    ? t('Continue to secure payment') +
                      ' · ' +
                      chargeMoney(
                        splitPayment && Number(firstPaymentAmount) > 0
                          ? String(Math.round(Number(firstPaymentAmount) * 100))
                          : cart.totals.total,
                        context,
                      )
                    : t('Place order') + ' · ' + chargeMoney(cart.totals.total, context)}
            </button>
          </div>
        </GuestPageAction>
        <p className="privacy-copy">{t('SMS updates are optional.')}</p>
      </aside>
    </form>
  );
}
