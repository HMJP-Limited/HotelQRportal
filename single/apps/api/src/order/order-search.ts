import type { Prisma } from '@prisma/client';
import { billPayments, billPaymentState } from '../finance/bill-balance.js';

// Search the purchased name, even when the live menu has since changed.
// Always combine with the caller's authorisation and collection predicates.
export async function orderSearch(
  db: Prisma.TransactionClient,
  text: string | undefined,
  outlets: string[],
  scope: Prisma.OrderWhereInput,
): Promise<Prisma.OrderWhereInput> {
  const q = text?.trim().slice(0, 80);
  if (!q) return {};
  const escape = (s: string) => s.replace(/[\\%_]/g, '\\$&');
  const match = (s: string) => ({ contains: escape(s), mode: 'insensitive' as const });
  const key = q.toLowerCase().replace(/\s+/g, ' ');
  const pattern = '%' + escape(q) + '%';
  const matches = await db.$queryRaw<{ id: string }[]>`
    SELECT o.id FROM orders o JOIN outlets s ON s.id=o."outletId"
    WHERE o."outletId"=ANY(${outlets}::text[]) AND NOT o."isSynthetic" AND
    (s."nameI18n"->>'en' ILIKE ${pattern} OR EXISTS (
      SELECT 1 FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot"->>'name' ILIKE ${pattern}
    ))`;
  const or: Prisma.OrderWhereInput[] = [
    { id: { in: matches.map((m) => m.id) } },
    { number: match(q.replace(/^#(?=.)/, '')) },
    { dailyNumber: match(q.replace(/^record\s*id\s*:?\s*(?=\d)/i, '')) },
    { room: { number: match(q.replace(/^room\s+(?=.)/i, '')) } },
    { table: { label: match(q.replace(/^table\s+(?=.)/i, '')) } },
    ...([
      'placed',
      'accepted',
      'preparing',
      'ready',
      'delivered',
      'cancelled',
      'voided',
      'expired',
      'refunded',
      'completed',
    ].includes(key)
      ? [{ status: key }]
      : []),
  ];
  if (['pickup', 'outlet pickup'].includes(key)) or.push({ room: null, table: null });
  if (key === 'room') or.push({ room: { isNot: null } });
  if (key === 'table') or.push({ table: { isNot: null } });
  for (const [method, label] of Object.entries({
    manual_pos: 'pay by pos terminal',
    manual_transfer: 'bank transfer to the hotel',
    cash_on_delivery: 'cash on delivery',
    owner_internal: 'owner order director',
    room_charge: 'charge to my room',
  }))
    if (label.includes(key)) or.push({ paymentMethod: method });
  if (['split', 'split order', 'split orders', 'breakfast'].includes(key)) {
    const ids =
      key === 'breakfast'
        ? await db.$queryRaw<
            { id: string }[]
          >`SELECT DISTINCT o.id FROM orders o JOIN breakfast_actions a ON a."orderId"=o.id AND a."propertyId"=o."propertyId" WHERE o."outletId"=ANY(${outlets}::text[])`
        : await db.$queryRaw<
            { id: string }[]
          >`SELECT DISTINCT o.id FROM orders o JOIN prep_tickets t ON t.order_id=o.id WHERE o."outletId"=ANY(${outlets}::text[]) AND t.destination<>o."outletId" AND t.stage<>'cancelled'`;
    or.push({ id: { in: ids.map((r) => r.id) } });
  }
  const paymentStates = {
    paid: ['paid'],
    pending: ['pending', 'partial'],
    'pending payment': ['pending', 'partial'],
    unpaid: ['pending', 'partial'],
    'partially paid': ['partial'],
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
    const matches = rows.filter((row) => states.includes(billPaymentState(row) ?? ''));
    or.push({ id: { in: matches.map((row) => row.id) } });
  }
  return { OR: or };
}
