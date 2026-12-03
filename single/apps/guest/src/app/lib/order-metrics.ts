import type { PaymentMethod } from '@hotelqr/contracts';

// Session storage is used only to deduplicate measurements in this tab.
// No cart IDs, guest attributes or order contents are sent to telemetry.
function key(cartId: string, event: string) {
  return 'hotelqr.measure.' + cartId + '.' + event;
}
export function menuOpened(cartId: string) {
  try {
    const start = key(cartId, 'opened');
    if (!sessionStorage.getItem(start)) sessionStorage.setItem(start, String(Date.now()));
  } catch {
    /* Metrics are optional when browser storage is unavailable. */
  }
}
export function firstItemAdded(cartId: string) {
  try {
    const start = Number(sessionStorage.getItem(key(cartId, 'opened')));
    if (!start) return;
    const elapsedMs = Math.min(86400000, Math.max(0, Date.now() - start));
    recordOnce(cartId, 'first_add', { event: 'first_add', elapsedMs });
  } catch {
    /* Ordering remains available without telemetry. */
  }
}
export function checkoutMetric(
  cartId: string,
  event: 'checkout_submitted' | 'order_saved',
  method: PaymentMethod,
) {
  recordOnce(cartId, event + '.' + method, { event, method });
}
function recordOnce(cartId: string, name: string, payload: object) {
  try {
    const marker = key(cartId, name);
    if (
      !sessionStorage.getItem(marker) &&
      navigator.sendBeacon(
        '/guest-api/telemetry/order-journey',
        new Blob([JSON.stringify(payload)], { type: 'application/json' }),
      )
    ) {
      sessionStorage.setItem(marker, '1');
    }
  } catch {
    /* Telemetry must not interrupt checkout or navigation. */
  }
}
