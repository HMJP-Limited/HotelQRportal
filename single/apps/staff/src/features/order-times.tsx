import './order-times.css';
export type OrderTiming = {
  placedAt?: string;
  staffPurchase?: string;
  executiveRequestedAt?: string;
  executiveDecision?: string;
  executiveZone?: string;
  paidAt?: string | null;
  postedAt?: string | null;
  clockState?: string | null;
};
export function OrderTimes({ order, zone }: { order: OrderTiming; zone?: string }) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: order.executiveZone ?? zone,
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
  function stamp(value?: string | null) {
    return value && Number.isFinite(Date.parse(value)) ? (
      <time dateTime={value}>{format.format(new Date(value))}</time>
    ) : (
      'Unavailable'
    );
  }
  const state = order.clockState;
  return (
    <span className="order-times">
      {order.staffPurchase && <span>{order.staffPurchase}</span>}
      {order.executiveDecision && (
        <>
          <span className="executive-kind">EXECUTIVE ORDER</span>
          <span className="executive-decision" data-decision={order.executiveDecision}>
            {order.executiveDecision}
          </span>
        </>
      )}
      <span>Order time · {stamp(order.executiveRequestedAt ?? order.placedAt)}</span>
      {(!order.executiveDecision ||
        order.paidAt ||
        order.postedAt ||
        order.executiveDecision === 'PERSONAL PAYMENT') && (
        <span data-paid={!!order.paidAt}>
          Paid time ·{' '}
          {order.paidAt ? (
            <>
              {state && state !== 'Paid' && state !== 'Not paid' && state + ' · '}
              {stamp(order.paidAt)}
            </>
          ) : order.postedAt ? (
            'Room posting'
          ) : state === 'Paid' ? (
            'Unavailable'
          ) : (
            (state ?? 'Unavailable')
          )}
        </span>
      )}
      {order.postedAt && <span>Posted to room · {stamp(order.postedAt)}</span>}
    </span>
  );
}
