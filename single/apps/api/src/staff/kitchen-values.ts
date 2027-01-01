import type { Prisma } from '@prisma/client';
import { timedBill, orderClock, dueOnBill } from '../finance/bill-balance.js';
import { financials } from '../finance/order-financials.js';
import { balances, divide, projection } from '../manager/settlement.js';
import { getPolicy } from '../order/breakfast-policy.js';

export const empty = () => ({ items: 0, vat: 0, service: 0, tip: 0, credit: 0, total: 0, due: 0 });
type Value = ReturnType<typeof empty>;
export function sumValues(rows: Value[]) {
  const result = empty();
  for (const row of rows)
    for (const key of Object.keys(result) as (keyof Value)[]) result[key] += row[key];
  return result;
}
// Allocate once across every line in the settlement, before filtering by
// station or ticket. Inclusive VAT is informational and never added twice.
export async function kitchenValues(
  db: Prisma.TransactionClient,
  ids: string[],
  clocks?: Map<string, ReturnType<typeof orderClock>>,
) {
  const values = new Map<string, Value>();
  if (!ids.length) return values;
  const orders = await db.order.findMany({
    where: { id: { in: [...new Set(ids)] } },
    include: {
      ...timedBill,
      items: { select: { id: true, linePriceMinor: true, status: true }, orderBy: { id: 'asc' } },
    },
  });
  const parts = await balances(db, ids);
  const nets = await financials(db, orders);
  const byOrder = new Map<string, typeof parts>();
  for (const part of parts) {
    const group = byOrder.get(part.order_id) ?? [];
    group.push(part);
    byOrder.set(part.order_id, group);
  }
  for (const o of orders) {
    if (clocks) clocks.set(o.id, orderClock(o));
    if (
      ['cancelled', 'voided', 'refunded', 'expired', 'rejected', 'cart_pending'].includes(o.status)
    )
      continue;
    const net = nets.get(o.id);
    const shares = byOrder.get(o.id) ?? [];
    for (const portion of shares.length ? shares : [undefined]) {
      const share = portion ? projection([portion]) : undefined;
      if (share?.voided) continue;
      const lines = o.items.filter(
        (i) =>
          !['voided', 'cancelled', 'refunded'].includes(i.status) &&
          (!share || share.lines.has(i.id)),
      );
      if (!lines.length) continue;
      const weights = lines.map((i) => Math.max(0, i.linePriceMinor));
      const credit = share?.credit ?? o.managerActions.reduce((n, a) => n + a.amountMinor, 0);
      const total = Math.max(0, (share?.totalMinor ?? o.totalMinor) - credit);
      const allocations = {
        items: share?.subtotalMinor ?? net?.subtotalMinor ?? o.subtotalMinor,
        vat: share?.taxMinor ?? net?.taxMinor ?? o.taxMinor,
        service: share?.serviceChargeMinor ?? net?.serviceChargeMinor ?? o.serviceChargeMinor,
        tip: share?.tipMinor ?? net?.tipMinor ?? o.tipMinor ?? 0,
        credit,
        total,
        due:
          o.paymentMethod === 'owner_internal'
            ? 0
            : Math.min(total, share?.dueMinor ?? dueOnBill(o)),
      };
      for (const key of Object.keys(allocations) as (keyof Value)[]) {
        const portions = divide(allocations[key], weights);
        lines.forEach((i, index) => {
          const v = values.get(i.id) ?? empty();
          v[key] = portions[index]!;
          values.set(i.id, v);
        });
      }
    }
  }
  return values;
}
export async function breakfastFigures(
  db: Prisma.TransactionClient,
  p: string,
  site: string,
  day: string,
  through = day,
  shift?: { start: Date; end: Date },
) {
  const { settings } = await getPolicy(db, p);
  const available = await db.$queryRaw<
    { dish: string; qty: number }[]
  >`select dish,sum(qty)::int qty from (select distinct on(detail->>'day',subject) detail->>'note' dish,(detail->>'value')::int qty from kitchen_log where site=${site} and action='breakfast' and detail->>'day' between ${day} and ${through} order by detail->>'day',subject,created desc) q group by dish order by dish`;
  const restaurants = await db.outlet.findMany({
    where: { propertyId: p, type: 'restaurant', status: 'active' },
    select: { id: true },
  });
  if (site !== (settings.outlet || (restaurants.length === 1 ? restaurants[0]?.id : undefined)))
    return null;
  const meals = await db.$queryRaw<
    { meal: string; status: string; qty: number }[]
  >`select coalesce(nullif(trim(e->>'meal'),''),'Unspecified') meal,e->>'status' status,count(*)::int qty from breakfast_register b cross join lateral jsonb_array_elements(b.entries)e where b."propertyId"=${p} and b."serviceDate" between ${day}::date and ${through}::date and e->>'status' in ('served','requested','ready','missed') group by 1,2 order by 1,2`;
  const bills = await db.$queryRaw<
    { id: string; number: string }[]
  >`select distinct o.id,o.number from breakfast_actions a join active_orders o on o.id=a."orderId" and o."propertyId"=a."propertyId" where a."propertyId"=${p} and a."serviceDate" between ${day}::date and ${through}::date and (${shift?.start ?? null}::timestamp is null or (o."placedAt">=${shift?.start ?? null} and o."placedAt"<${shift?.end ?? null})) and not o."isSynthetic" and o.status not in ('cancelled','voided','refunded','expired','rejected') and o."paymentMethod"<>'owner_internal' order by o.number`;
  const ids = bills.map((b) => b.id);
  const values = await kitchenValues(db, ids);
  const items = await db.orderItem.findMany({
    where: { orderId: { in: ids } },
    select: { id: true, orderId: true },
  });
  return {
    available,
    meals,
    charges: bills.map((b) => ({
      number: b.number,
      ...sumValues(items.filter((i) => i.orderId === b.id).map((i) => values.get(i.id) ?? empty())),
    })),
  };
}
