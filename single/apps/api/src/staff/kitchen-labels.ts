import type { Prisma } from '@prisma/client';
import { timedBill, orderClock } from '../finance/bill-balance.js';
import { discountLabelCredits, orderDiscountLabels } from '../order/discount-labels.js';
import { modifiedOrders } from '../order/order-change-history.js';
import { executiveLinks } from '../order/executive-display.js';

export async function kitchenLabels(
  db: Prisma.TransactionClient,
  propertyId: string,
  ids: string[],
) {
  if (!ids.length) return new Map<string, never>();
  const [bills, modified, links, flags] = await Promise.all([
    db.order.findMany({
      where: { propertyId, id: { in: ids } },
      select: {
        id: true,
        status: true,
        currency: true,
        paymentMethod: true,
        totalMinor: true,
        ...timedBill,
        managerActions: discountLabelCredits,
        items: { select: { status: true, menuItemSnapshot: true } },
      },
    }),
    modifiedOrders(db, propertyId, ids),
    executiveLinks(db, propertyId, ids),
    db.$queryRaw<{ id: string; breakfast: boolean; split: boolean }[]>`select o.id,
 exists(select from breakfast_actions b where b."orderId"=o.id and b."propertyId"=o."propertyId") breakfast,
 exists(select from prep_tickets t where t.order_id=o.id and t.destination<>o."outletId" and t.stage<>'cancelled') split
 from active_orders o where o."propertyId"=${propertyId} and o.id=any(${ids}::text[])`,
  ]);
  const tags = new Map(flags.map((f) => [f.id, f]));
  return new Map(
    bills.map((b) => {
      const { discountMinor, promotionMinor } = orderDiscountLabels(b);
      return [
        b.id,
        {
          ...orderClock(b),
          ...links.get(b.id),
          breakfast: tags.get(b.id)?.breakfast,
          split: tags.get(b.id)?.split,
          modified: modified.has(b.id),
          discountMinor: discountMinor ? 1 : 0,
          promotionMinor: promotionMinor ? 1 : 0,
        },
      ] as const;
    }),
  );
}
