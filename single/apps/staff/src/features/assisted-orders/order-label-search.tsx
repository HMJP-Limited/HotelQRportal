export const orderSearchLabels = [
  'Pending payment',
  'Paid',
  'Executive Order',
  'Discount',
  'Promo',
  'Modified',
  'Split order',
  'Breakfast',
];

export function OrderSearchHints({ id }: { id: string }) {
  return (
    <datalist id={id}>
      {[...orderSearchLabels, 'Partially paid', 'No charge', 'Cancelled', 'Voided', 'Refunded'].map(
        (label) => (
          <option key={label} value={label} />
        ),
      )}
    </datalist>
  );
}

export function matchesOrderLabel(
  query: string,
  row: {
    paymentState?: 'paid' | 'pending' | 'partial' | 'owner' | 'no_charge' | null;
    paymentMethod?: string;
    status?: string;
    breakfast?: boolean;
    split?: boolean;
    modified?: boolean;
    discountMinor?: number;
    promotionMinor?: number;
  },
) {
  const key = query
    .trim()
    .toLowerCase()
    .replace(/[\s_/-]+/g, ' ');
  if (['paid', 'paid order', 'paid orders', 'fully paid'].includes(key))
    return row.paymentState === 'paid';
  if (
    [
      'pending',
      'pending payment',
      'pending payments',
      'payment pending',
      'unpaid',
      'not paid',
      'balance due',
      'outstanding',
    ].includes(key)
  )
    return row.paymentState === 'pending' || row.paymentState === 'partial';
  if (['partial payment', 'partially paid', 'part paid'].includes(key))
    return row.paymentState === 'partial';
  if (key === 'no charge') return row.paymentState === 'no_charge';
  if (
    [
      'executive',
      'executive order',
      'executive orders',
      'executive account',
      'owner order',
      'management order',
      'executive management order',
    ].includes(key)
  )
    return row.paymentState === 'owner' || row.paymentMethod === 'owner_internal';
  if (['discount', 'discounts', 'discounted', 'discounted order'].includes(key))
    return !!row.discountMinor;
  if (['promo', 'promotion', 'promotions', 'promoted order'].includes(key))
    return !!row.promotionMinor;
  if (['modified', 'edited', 'modified order', 'modified orders', 'amended'].includes(key))
    return !!row.modified;
  if (['split', 'split order', 'split orders'].includes(key)) return !!row.split;
  if (['breakfast', 'breakfast order', 'breakfast orders'].includes(key)) return !!row.breakfast;
  if (
    [
      'placed',
      'accepted',
      'preparing',
      'ready',
      'out for delivery',
      'delivered',
      'completed',
      'cancelled',
      'canceled',
      'voided',
      'refunded',
      'expired',
    ].includes(key)
  )
    return row.status?.replaceAll('_', ' ') === (key === 'canceled' ? 'cancelled' : key);
  return undefined;
}
