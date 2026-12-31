export function nativeOrderTimes(
  order: {
    placedAt?: string | null;
    paidAt?: string | null;
    postedAt?: string | null;
    clockState?: string;
  },
  timeZone?: string,
) {
  const stamp = (d: string) => new Date(d).toLocaleString('en-GB', { timeZone });
  const payment = order.paidAt
    ? (order.clockState === 'Partial' ? 'Partial · ' : '') + stamp(order.paidAt)
    : order.postedAt
      ? 'Room posting · ' + stamp(order.postedAt)
      : order.clockState === 'Paid'
        ? 'Unavailable'
        : (order.clockState ?? 'Unavailable');
  return (
    'Order time · ' +
    (order.placedAt ? stamp(order.placedAt) : 'Unavailable') +
    '\nPaid time · ' +
    payment
  );
}
