import { matchesOrderLabel } from '../assisted-orders/order-label-search.js';
import type { OrderTiming } from '../order-times.js';
export type Flags = OrderTiming & {
  split?: boolean;
  breakfast?: boolean;
  modified?: boolean;
  discountMinor?: number;
  promotionMinor?: number;
  status?: string;
};
const states = {
  Paid: 'paid',
  'Not paid': 'pending',
  Partial: 'partial',
  Executive: 'owner',
  'No charge': 'no_charge',
} as const;
export function labelMatch(text: string, row: Flags) {
  const key = text.toLowerCase().trim();
  if (key === 'new ticket' || key === 'new tickets')
    return row.status === 'placed' || row.status === 'waiting';
  if (
    row.executiveDecision &&
    (key === 'executive' ||
      key === 'executive order' ||
      key === 'executive orders' ||
      key === row.executiveDecision.toLowerCase())
  )
    return true;
  if (
    [
      'approved',
      'declined',
      'not yet approved',
      'correction requested',
      'disputed',
      'personal payment',
    ].includes(key)
  )
    return row.executiveDecision?.toLowerCase() === key;
  return matchesOrderLabel(text, {
    ...row,
    paymentState:
      states[row.clockState as keyof typeof states] ??
      (row.executiveDecision ? 'owner' : undefined),
  });
}
export function Labels({ row }: { row: Flags }) {
  return (
    <span className="register-order-labels">
      {row.clockState && (
        <span data-tone={row.clockState === 'Paid' ? 'success' : 'warning'}>
          {row.clockState === 'Executive'
            ? 'Executive order'
            : row.clockState === 'Partial'
              ? 'Partially paid'
              : row.clockState}
        </span>
      )}
      {row.executiveDecision && <span>{row.executiveDecision}</span>}
      {row.split && <span data-tone="brand">Split order</span>}
      {row.breakfast && <span>Breakfast</span>}
      {!!row.discountMinor && <span>Discount</span>}
      {!!row.promotionMinor && <span>Promo</span>}
      {row.modified && <span>Modified</span>}
    </span>
  );
}
