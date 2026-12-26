import { deliveredSales } from '../finance/order-financials.js';
import { Prisma } from '@prisma/client';
import { dateWindow } from '../reports/report-calendar.js';
import { COMPLETED } from '../superadmin/system-overview.js';
export function costReview(
  sales: number,
  tax: number,
  service: number,
  tips: number,
  expenses: number,
  cost: number,
  lines: number,
  missing: number,
) {
  const net = sales - tax - service - tips;
  const covered = lines > 0 && missing === 0;
  return {
    salesMinor: sales,
    taxMinor: tax,
    serviceMinor: service,
    tipsMinor: tips,
    netRevenueMinor: net,
    approvedExpensesMinor: expenses,
    verifiedCostMinor: cost,
    lines,
    missing,
    coverageRate: lines ? (lines - missing) / lines : null,
    grossProfitMinor: covered ? net - cost : null,
    operatingEstimateMinor: covered ? net - cost - expenses : null,
    marginRate: covered && net > 0 ? (net - cost - expenses) / net : null,
  };
}

/** The caller must authorise the property and outlet before reading the ledger. */
export async function hotelTrading(
  db: Prisma.TransactionClient,
  p: string,
  zone: string,
  currency: string,
  from: string,
  to: string,
  outletId?: string,
  categoryId?: string,
) {
  const w = dateWindow(from, to, zone);
  const scope = { propertyId: p, outletId };
  const dates = { gte: new Date(from), lte: new Date(to) };
  const done = Prisma.sql`o."propertyId"=${p} AND o.currency=${currency} AND NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal' AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${w.start} AND o."deliveredAt"<${w.end} ${outletId ? Prisma.sql`AND o."outletId"=${outletId}` : Prisma.empty}`;
  const current = await deliveredSales(db, [p], w.start, w.end, outletId, currency);
  const expenses = await db.expense.aggregate({
    where: { ...scope, categoryId, currency, status: 'approved', incurredOn: dates },
    _sum: { amountMinor: true },
  });
  const [lines] = await db.$queryRaw<
    { n: number; missing: number; cost: number }[]
  >`SELECT count(*)::int n,count(*) FILTER (WHERE cost IS NULL)::int missing,coalesce(sum(cost),0)::float8 cost FROM (SELECT CASE WHEN jsonb_typeof(i."menuItemSnapshot"->'costPriceMinor')='number' AND i."menuItemSnapshot"->>'costCurrency'=o.currency AND i."menuItemSnapshot"->>'costPriceMinor' ~ '^[0-9]+$' THEN (i."menuItemSnapshot"->>'costPriceMinor')::numeric*i.quantity END cost FROM order_items i JOIN active_orders o ON o.id=i."orderId" WHERE ${done} AND i.status NOT IN ('voided','cancelled','rejected','unavailable')) l`;
  const sum = current.reduce(
    (a, r) => ({
      totalMinor: a.totalMinor + r._sum.totalMinor,
      taxMinor: a.taxMinor + r._sum.taxMinor,
      serviceChargeMinor: a.serviceChargeMinor + r._sum.serviceChargeMinor,
      tipMinor: a.tipMinor + r._sum.tipMinor,
    }),
    { totalMinor: 0, taxMinor: 0, serviceChargeMinor: 0, tipMinor: 0 },
  );
  const review = costReview(
    sum.totalMinor ?? 0,
    sum.taxMinor ?? 0,
    sum.serviceChargeMinor ?? 0,
    sum.tipMinor ?? 0,
    expenses._sum.amountMinor ?? 0,
    lines.cost,
    lines.n,
    lines.missing,
  );

  return {
    ...review,
    timeZone: zone,
    currency,
    orders: current.reduce((n, r) => n + r._count._all, 0),
  };
}
