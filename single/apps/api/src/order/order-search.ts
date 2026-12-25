import { OrderStatusSchema } from '@hotelqr/contracts';
import { modifiedOrders } from './order-change-history.js';
import type { Prisma } from '@prisma/client';
import { billPayments, billPaymentState, portionPaymentState } from '../finance/bill-balance.js';

// Search the purchased name, even when the live menu has since changed.
// Always combine with the caller's authorisation and collection predicates.
export async function orderSearch(
  db: Prisma.TransactionClient,
  text: string | undefined,
  outlets: string[],
  scope: Prisma.OrderWhereInput,
  sales?: Awaited<ReturnType<typeof import('../manager/settlement.js').saleScope>>,
  registered: string[] = [],
): Promise<Prisma.OrderWhereInput> {
  const q = text?.trim().slice(0, 80);
  if (!q) return {};
  const escape = (s: string) => s.replace(/[\\%_]/g, '\\$&');
  const match = (s: string) => ({ contains: escape(s), mode: 'insensitive' as const });
  const key = q
    .toLowerCase()
    .replace(/[\s_/-]+/g, ' ')
    .trim();
  const paymentStates = {
    paid: ['paid'],
    'paid order': ['paid'],
    'paid orders': ['paid'],
    'fully paid': ['paid'],
    pending: ['pending', 'partial'],
    'pending payment': ['pending', 'partial'],
    'payment pending': ['pending', 'partial'],
    'balance due': ['pending', 'partial'],
    outstanding: ['pending', 'partial'],
    'not paid': ['pending', 'partial'],
    'pending payments': ['pending', 'partial'],
    'pending order': ['pending', 'partial'],
    'pending orders': ['pending', 'partial'],
    unpaid: ['pending', 'partial'],
    'partially paid': ['partial'],
    'partial payment': ['partial'],
    'part paid': ['partial'],
    'no charge': ['no_charge'],
  };
  const states = paymentStates[key as keyof typeof paymentStates];
  if (Object.hasOwn(paymentStates, key)) {
    // Use the same balance as the displayed badge, including credits and partial payments.
    const rows = await db.order.findMany({
      where: {
        AND: [
          scope,
          {
            status: { notIn: ['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'] },
            paymentMethod: { not: 'owner_internal' },
          },
        ],
      },
      select: { id: true, totalMinor: true, status: true, paymentMethod: true, ...billPayments },
    });
    const project = await sales?.load(rows.map((r) => r.id));
    const matches = rows.filter((row) => {
      const share = project?.(row.id);
      if (!share) return states.includes(billPaymentState(row) ?? '');
      return states.includes(portionPaymentState(share));
    });
    return { id: { in: matches.map((row) => row.id) } };
  }
  if (
    ['modified', 'modified order', 'modified orders', 'edited', 'edited order', 'amended'].includes(
      key,
    )
  ) {
    const orders = await db.order.findMany({
      where: scope,
      select: { id: true, propertyId: true },
    });
    const grouped = new Map<string, string[]>();
    for (const { id, propertyId } of orders) {
      if (sales?.includes(id)) continue;
      const ids = grouped.get(propertyId) ?? [];
      ids.push(id);
      grouped.set(propertyId, ids);
    }
    const matches = await Promise.all(
      [...grouped].map(([propertyId, ids]) => modifiedOrders(db, propertyId, ids)),
    );
    return { id: { in: matches.flatMap((ids) => [...ids]) } };
  }
  if (
    [
      'executive',
      'executive order',
      'executive orders',
      'management order',
      'executive management order',
      'owner',
      'owner order',
      'director order',
      'executive account',
      'owner account',
    ].includes(key)
  )
    return { paymentMethod: 'owner_internal' };
  if (
    ['discount', 'discounts', 'discounted', 'discounted order', 'discounted orders'].includes(key)
  ) {
    const discount = {
      managerActions: { some: { action: 'discount', status: 'completed', amountMinor: { gt: 0 } } },
    };
    if (!sales) return discount;
    const rows = await db.order.findMany({
      where: { AND: [scope, discount] },
      select: { id: true },
    });
    return { id: { in: rows.filter(({ id }) => !sales.includes(id)).map(({ id }) => id) } };
  }
  const pattern = '%' + escape(q) + '%';
  const matches = await db.$queryRaw<{ id: string }[]>`
    SELECT o.id FROM active_orders o JOIN outlets s ON s.id=o."outletId"
    LEFT JOIN paid_order_outlets m ON m.order_id=o.id AND o.id=ANY(${registered}::text[])
    LEFT JOIN outlets r ON r.id=m.outlet_id
    WHERE NOT o."isSynthetic" AND ((exists(select 1 from split_sales ss join outlets d on d.id=ss.destination where ss.order_id=o.id and ss.destination=any(${outlets}::text[]) and (d."nameI18n"->>'en' ilike ${pattern} or exists(select 1 from order_items i where i.id=any(ss.line_ids) and i."menuItemSnapshot"->>'name' ilike ${pattern})))) or ( (o."outletId"=ANY(${outlets}::text[]) OR m.order_id IS NOT NULL) AND
    (COALESCE(r."nameI18n"->>'en', s."nameI18n"->>'en') ILIKE ${pattern} OR EXISTS (
      SELECT 1 FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot"->>'name' ILIKE ${pattern}
    ))))`;
  const or: Prisma.OrderWhereInput[] = [
    { id: { in: matches.map((m) => m.id) } },
    { number: match(q.replace(/^#(?=.)/, '')) },
    { dailyNumber: match(q.replace(/^record\s*id\s*:?\s*(?=\d)/i, '')) },
    { room: { number: match(q.replace(/^room\s+(?=.)/i, '')) } },
    { table: { label: match(q.replace(/^table\s+(?=.)/i, '')) } },
  ];
  const status = OrderStatusSchema.safeParse(
    (
      { canceled: 'cancelled', cancel: 'cancelled', void: 'voided', refund: 'refunded' } as Record<
        string,
        string
      >
    )[key] ?? key.replace(/ +/g, '_'),
  );
  if (status.success) or.push({ status: status.data });
  if (['pickup', 'outlet pickup'].includes(key)) or.push({ room: null, table: null });
  if (key === 'room') or.push({ room: { isNot: null } });
  if (key === 'table') or.push({ table: { isNot: null } });
  for (const [method, label] of Object.entries({
    manual_pos: 'pay by pos terminal',
    manual_transfer: 'bank transfer to the hotel',
    cash_on_delivery: 'cash on delivery',
    owner_internal:
      'owner order owner account director executive account executive order executive management executive / management order',
    room_charge: 'charge to my room',
  }))
    if (label.includes(key)) or.push({ paymentMethod: method });
  if (
    [
      'split',
      'split order',
      'split orders',
      'breakfast',
      'breakfast order',
      'breakfast orders',
    ].includes(key)
  ) {
    const ids = key.startsWith('breakfast')
      ? await db.$queryRaw<
          { id: string }[]
        >`SELECT DISTINCT o.id FROM active_orders o JOIN breakfast_actions a ON a."orderId"=o.id AND a."propertyId"=o."propertyId" WHERE o."outletId"=ANY(${outlets}::text[]) OR o.id=ANY(${registered}::text[])`
      : await db.$queryRaw<
          { id: string }[]
        >`SELECT DISTINCT o.id FROM active_orders o JOIN prep_tickets t ON t.order_id=o.id WHERE (o."outletId"=ANY(${outlets}::text[]) OR t.destination=ANY(${outlets}::text[]) OR o.id=ANY(${registered}::text[])) AND t.destination<>o."outletId" AND t.stage<>'cancelled'`;
    or.push({ id: { in: ids.map((r) => r.id) } });
  }
  if (['promo', 'promotion', 'promotions', 'promo code', 'promoted order'].includes(key)) {
    or.push(
      key === 'promo code'
        ? { promoRedemption: { is: { codeUsed: true } } }
        : {
            items: {
              some: {
                status: { notIn: ['cancelled', 'voided'] },
                menuItemSnapshot: { path: ['discountMinor'], gt: 0 },
              },
            },
          },
    );
  } else or.push({ promoRedemption: { is: { campaignName: match(q) } } });
  return { OR: or };
}
