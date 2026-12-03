'use client';

import { guestText } from '../../lib/journey-copy';
import { PlaceOrderResponseSchema } from '@hotelqr/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { guestClient } from '../../lib/guest-client';

export function PaymentReturn({
  orderId: providedOrderId,
  language,
}: {
  orderId?: string;
  language: string;
}) {
  const t = guestText(language);
  const [orderId, setOrderId] = useState(providedOrderId ?? '');
  const [status, setStatus] = useState('Verifying your payment…');
  const [heading, setHeading] = useState('Payment verification');
  useEffect(() => {
    const resolved = providedOrderId ?? sessionStorage.getItem('hotelqr-payment-order') ?? '';
    setOrderId(resolved);
    if (!resolved) {
      setStatus('We could not identify the order in this browser.');
      return;
    }
    let cancelled = false;
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      try {
        const order = PlaceOrderResponseSchema.parse(await guestClient(`orders/${resolved}`));
        if (cancelled) return;
        if (['cancelled', 'voided'].includes(order.status)) {
          setStatus('Order cancelled');
          return;
        }
        if (order.status !== 'cart_pending' && order.order.paymentMethod === 'card') {
          const captured = order.payment?.outstandingMinor === '0';
          setHeading(captured ? 'Payment confirmed' : 'Payment authorised');
          setStatus(
            captured
              ? 'Payment verified. Your order is with the hotel.'
              : 'Your bank has authorised payment. Your order is with the hotel.',
          );
          return;
        }
      } catch {
        /* reconciliation may still be catching up */
      }
      if (!cancelled && attempts < 60) window.setTimeout(() => void poll(), 2_000);
      else if (!cancelled)
        setStatus(
          'Verification is taking longer than expected. You can safely check the order again.',
        );
    };
    void poll();
    return () => {
      cancelled = true;
    };
  }, [providedOrderId]);
  return (
    <main
      lang={language}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="guest-shell centre-state"
    >
      <div className="payment-spinner" aria-hidden="true">
        ✓
      </div>
      <h1>{t(heading)}</h1>
      <p role="status">{t(status)}</p>
      {orderId ? (
        <Link href={`/orders/${orderId}`}>{t('View order')}</Link>
      ) : (
        <Link href="/menu">{t('Return to menu')}</Link>
      )}
    </main>
  );
}
