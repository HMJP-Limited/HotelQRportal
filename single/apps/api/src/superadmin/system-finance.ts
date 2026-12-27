import { deliveredSales, reviewOrders } from '../finance/order-financials.js';
import { hotelTrading } from '../finance/trading.js';
import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { SystemFinanceQuery, SystemFinanceReport } from '@hotelqr/contracts';
import { COMPLETED } from './system-overview.js';
type Property = {
  id: string;
  name: string;
  baseCurrency: string;
  timeZone?: string;
  outlets: Array<{ id: string; nameI18n: Prisma.JsonValue }>;
};
export function minor(value: number | null): bigint {
  if (!Number.isSafeInteger(value ?? 0))
    throw new Error('Financial aggregate exceeds the exact integer range');
  return BigInt(value ?? 0);
}
const text = (value: bigint) => value.toString();
const sum = <T>(rows: T[], fn: (row: T) => bigint) => rows.reduce((n, row) => n + fn(row), 0n);
function outletName(value: Prisma.JsonValue) {
  const names = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const name =
    names.en ?? names['en-NG'] ?? Object.values(names).find((v) => typeof v === 'string');
  return typeof name === 'string' ? name : 'Outlet';
}
export async function collectSystemFinance(
  db: Prisma.TransactionClient,
  ownedProperties: Property[],
  q: SystemFinanceQuery,
  now: Date,
): Promise<
  SystemFinanceReport & {
    checks?: Awaited<ReturnType<typeof reviewOrders>>;
    hotelDay?: Awaited<ReturnType<typeof hotelTrading>>;
  }
> {
  const properties = q.propertyId
    ? ownedProperties.filter((p) => p.id === q.propertyId)
    : ownedProperties;
  if (q.propertyId && !properties.length) throw new NotFoundException('Property not found');
  if (q.outletId && !properties.some((p) => p.outlets.some((o) => o.id === q.outletId)))
    throw new NotFoundException('Outlet not found in this property');
  const ids = properties.map((p) => p.id),
    currency = q.currency;
  const start = new Date(q.from),
    end = new Date(Date.parse(q.to) + 86400000);
  const scope = { propertyId: { in: ids }, ...(q.outletId ? { outletId: q.outletId } : {}) };
  const orders = { ...scope, isSynthetic: false };
  const completed = { ...orders, status: { in: COMPLETED }, deliveredAt: { gte: start, lt: end } };
  const expenses = { ...scope, status: 'approved', incurredOn: { gte: start, lt: end } };
  const capturedStates = [
    'captured',
    'refunded',
    'partially_refunded',
    'refund_initiating',
    'refund_pending',
    'refund_unknown',
  ];
  // Raw aggregates have explicit authorized-property predicates because raw SQL
  // does not pass through TenantPrismaClient middleware. All values are bound.
  const sqlOrderScope = ids.length
    ? Prisma.sql`o."propertyId" IN (${Prisma.join(ids)}) AND o."isSynthetic" = false ${q.outletId ? Prisma.sql`AND o."outletId" = ${q.outletId}` : Prisma.empty}`
    : Prisma.sql`FALSE`;
  const sqlExpenseScope = ids.length
    ? Prisma.sql`e."propertyId" IN (${Prisma.join(ids)}) ${q.outletId ? Prisma.sql`AND e."outletId" = ${q.outletId}` : Prisma.empty}`
    : Prisma.sql`FALSE`;
  type Capture = {
    outletId: string;
    currency: string;
    method: string;
    count: number;
    amount: string;
    refunds: string;
  };
  type Daily = { date: string; kind: string; amount: string };
  const validCost = Prisma.sql`jsonb_typeof(i."menuItemSnapshot"->'costPriceMinor') = 'number' AND (i."menuItemSnapshot"->>'costPriceMinor') ~ '^[0-9]+$'`;
  const pricedCost = Prisma.sql`${validCost} AND i."menuItemSnapshot"->>'costCurrency' = o."currency"`;
  const budgetWhere = {
    propertyId: { in: ids },
    currency,
    periodStart: { lt: end },
    periodEnd: { gte: start },
    ...(q.outletId ? { OR: [{ outletId: q.outletId }, { outletId: null }] } : {}),
  };
  const [
    orderGroups,
    expenseGroups,
    captures,
    costs,
    dailyRows,
    pendingPayments,
    failedPayments,
    refundPending,
    approvals,
    openCashDays,
    closeouts,
    totalBudgets,
    compensatedOrders,
  ] = await Promise.all([
    deliveredSales(db, ids, start, end, q.outletId),
    db.expense.groupBy({
      by: ['propertyId', 'outletId', 'categoryId', 'currency'],
      where: expenses,
      _count: { _all: true },
      _sum: { amountMinor: true },
    }),
    db.$queryRaw<Capture[]>(
      Prisma.sql`SELECT o."outletId", p.currency, p.method, COUNT(*)::int AS count, SUM(p."amountMinor")::text AS amount, COALESCE(SUM(p."refundedAmountMinor"),0)::text AS refunds FROM payments p JOIN active_orders o ON o.id=p."orderId" WHERE ${sqlOrderScope} AND p."capturedAt">=${start} AND p."capturedAt"<${end} AND p.status IN (${Prisma.join(capturedStates)}) GROUP BY o."outletId",p.currency,p.method`,
    ),
    db.$queryRaw<Array<{ known: string; costed: number; missing: number; unverified: number }>>(
      Prisma.sql`SELECT COALESCE(SUM(CASE WHEN ${pricedCost} THEN (i."menuItemSnapshot"->>'costPriceMinor')::numeric * i.quantity ELSE 0 END),0)::text AS known, COUNT(*) FILTER(WHERE ${pricedCost})::int AS costed, COUNT(*) FILTER(WHERE NOT COALESCE(${validCost},false))::int AS missing, COUNT(*) FILTER(WHERE COALESCE(${validCost},false) AND (i."menuItemSnapshot"->>'costCurrency' IS DISTINCT FROM o.currency))::int AS unverified FROM order_items i JOIN active_orders o ON o.id=i."orderId" WHERE ${sqlOrderScope} AND o.currency=${currency} AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${start} AND o."deliveredAt"<${end} AND i.status NOT IN ('voided','cancelled','rejected','unavailable')`,
    ),
    db.$queryRaw<Daily[]>(Prisma.sql`
      SELECT to_char(p."capturedAt",'YYYY-MM-DD') AS date, 'captured' AS kind, SUM(p."amountMinor")::text AS amount FROM payments p JOIN active_orders o ON o.id=p."orderId" WHERE ${sqlOrderScope} AND p.currency=${currency} AND p."capturedAt">=${start} AND p."capturedAt"<${end} AND p.status IN (${Prisma.join(capturedStates)}) GROUP BY 1
      UNION ALL SELECT to_char(o."deliveredAt",'YYYY-MM-DD'), 'completed', SUM(o.net_total)::text FROM financial_orders o WHERE ${sqlOrderScope} AND o."paymentMethod"<>'owner_internal' AND o.currency=${currency} AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${start} AND o."deliveredAt"<${end} GROUP BY 1
      UNION ALL SELECT to_char(e."incurredOn",'YYYY-MM-DD'), 'expense', SUM(e."amountMinor")::text FROM expenses e WHERE ${sqlExpenseScope} AND e.currency=${currency} AND e.status='approved' AND e."incurredOn">=${start} AND e."incurredOn"<${end} GROUP BY 1`),
    db.payment.aggregate({
      where: { order: orders, currency, status: { in: ['pending', 'initializing', 'authorised'] } },
      _count: { _all: true },
      _sum: { amountMinor: true },
    }),
    db.payment.count({
      where: { order: orders, currency, status: 'failed', updatedAt: { gte: start, lt: end } },
    }),
    db.payment.count({
      where: {
        order: orders,
        currency,
        status: { in: ['refund_initiating', 'refund_pending', 'refund_unknown'] },
      },
    }),
    db.expense.aggregate({
      where: { ...scope, currency, status: 'submitted' },
      _count: { _all: true },
      _sum: { amountMinor: true },
    }),
    db.businessDay.count({ where: { ...scope, currency, status: 'open' } }),
    db.businessDay.groupBy({
      by: ['varianceMinor'],
      where: { ...scope, currency, status: 'closed', closedAt: { gte: start, lt: end } },
      _count: { _all: true },
    }),
    db.budget.count({ where: budgetWhere }),
    db.order.count({ where: { ...completed, currency, status: 'completed_with_comp' } }),
  ]);
  const selectedOrders = orderGroups.filter((r) => r.currency === currency),
    selectedExpenses = expenseGroups.filter((r) => r.currency === currency),
    selectedCaptures = captures.filter((r) => r.currency === currency);
  const categoryIds = [...new Set(selectedExpenses.map((r) => r.categoryId))];
  const pageSize = 8,
    pageCount = Math.max(1, Math.ceil(totalBudgets / pageSize)),
    page = Math.min(q.budgetPage, pageCount);
  const [categories, budgets] = await Promise.all([
    db.expenseCategory.findMany({
      where: { propertyId: { in: ids }, id: { in: categoryIds } },
      select: { id: true, name: true, propertyId: true },
    }),
    db.budget.findMany({
      where: budgetWhere,
      orderBy: [{ periodStart: 'desc' }, { id: 'asc' }],
      take: pageSize,
      skip: (page - 1) * pageSize,
      select: {
        id: true,
        propertyId: true,
        name: true,
        outletId: true,
        categoryId: true,
        periodStart: true,
        periodEnd: true,
        amountMinor: true,
        category: { select: { name: true } },
      },
    }),
  ]);
  const budgetItems = await Promise.all(
    budgets.map(async (budget) => {
      // Each budget is compared with approved spend in its ENTIRE own period and
      // scope; overlapping/property budgets must never be added into one limit.
      const spent = await db.expense.aggregate({
        where: {
          propertyId: budget.propertyId,
          currency,
          status: 'approved',
          incurredOn: {
            gte: budget.periodStart,
            lt: new Date(budget.periodEnd.getTime() + 86400000),
          },
          ...(budget.outletId ? { outletId: budget.outletId } : {}),
          ...(budget.categoryId ? { categoryId: budget.categoryId } : {}),
        },
        _sum: { amountMinor: true },
      });
      const property = properties.find((p) => p.id === budget.propertyId)!;
      return {
        id: budget.id,
        name: budget.name,
        propertyName: property.name,
        outletName: budget.outletId
          ? outletName(property.outlets.find((o) => o.id === budget.outletId)?.nameI18n ?? null)
          : null,
        categoryName: budget.category?.name ?? null,
        from: budget.periodStart.toISOString().slice(0, 10),
        to: budget.periodEnd.toISOString().slice(0, 10),
        amountMinor: text(minor(budget.amountMinor)),
        spentMinor: text(minor(spent._sum.amountMinor)),
        remainingMinor: text(minor(budget.amountMinor) - minor(spent._sum.amountMinor)),
      };
    }),
  );
  const captured = sum(selectedCaptures, (r) => BigInt(r.amount)),
    refunds = sum(selectedCaptures, (r) => BigInt(r.refunds));
  const daily = Array.from(
    { length: Math.round((end.getTime() - start.getTime()) / 86400000) },
    (_, i) => {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
      const amount = (kind: string) =>
        text(
          sum(
            dailyRows.filter((r) => r.date === date && r.kind === kind),
            (r) => BigInt(r.amount),
          ),
        );
      return {
        date,
        capturedMinor: amount('captured'),
        completedOrderValueMinor: amount('completed'),
        expenseMinor: amount('expense'),
      };
    },
  );
  const cost = costs[0];
  return {
    ...(properties.length === 1 && properties[0].timeZone
      ? {
          hotelDay: await hotelTrading(
            db,
            properties[0].id,
            properties[0].timeZone,
            currency,
            q.from,
            q.to,
            q.outletId,
          ),
        }
      : {}),
    checks: await reviewOrders(db, ids, q.outletId, { start, end, currency }),
    generatedAt: now.toISOString(),
    from: q.from,
    to: q.to,
    currency,
    availableCurrencies: [
      ...new Set([
        currency,
        ...properties.map((p) => p.baseCurrency),
        ...orderGroups.map((r) => r.currency),
        ...expenseGroups.map((r) => r.currency),
        ...captures.map((r) => r.currency),
      ]),
    ].sort(),
    scope: {
      propertyCount: properties.length,
      outletCount: properties
        .flatMap((p) => p.outlets)
        .filter((o) => !q.outletId || o.id === q.outletId).length,
      propertyId: q.propertyId ?? null,
      outletId: q.outletId ?? null,
    },
    totals: {
      completedOrderValueMinor: text(sum(selectedOrders, (r) => minor(r._sum.totalMinor))),
      completedOrders: selectedOrders.reduce((n, r) => n + r._count._all, 0),
      capturedMinor: text(captured),
      captureCount: selectedCaptures.reduce((n, r) => n + r.count, 0),
      refundAdjustmentsMinor: text(refunds),
      retainedCaptureMinor: text(captured - refunds),
      approvedExpenseMinor: text(sum(selectedExpenses, (r) => minor(r._sum.amountMinor))),
      expenseCount: selectedExpenses.reduce((n, r) => n + r._count._all, 0),
      knownItemCostMinor: cost?.known ?? '0',
      costedLines: cost?.costed ?? 0,
      missingCostLines: cost?.missing ?? 0,
      unverifiedCostCurrencyLines: cost?.unverified ?? 0,
    },
    exceptions: {
      pendingPayments: pendingPayments._count._all,
      pendingPaymentMinor: text(minor(pendingPayments._sum.amountMinor)),
      failedPayments,
      refundPending,
      expenseApprovals: approvals._count._all,
      expenseApprovalMinor: text(minor(approvals._sum.amountMinor)),
      openCashDays,
      compensatedOrders,
    },
    daily,
    paymentMethods: [...new Set(selectedCaptures.map((r) => r.method))].sort().map((method) => {
      const rows = selectedCaptures.filter((r) => r.method === method);
      return {
        method,
        count: rows.reduce((n, r) => n + r.count, 0),
        capturedMinor: text(sum(rows, (r) => BigInt(r.amount))),
        refundAdjustmentsMinor: text(sum(rows, (r) => BigInt(r.refunds))),
      };
    }),
    categories: categories
      .map((c) => {
        const rows = selectedExpenses.filter((r) => r.categoryId === c.id);
        return {
          id: c.id,
          name: c.name,
          propertyName: properties.find((p) => p.id === c.propertyId)!.name,
          count: rows.reduce((n, r) => n + r._count._all, 0),
          amountMinor: text(sum(rows, (r) => minor(r._sum.amountMinor))),
        };
      })
      .sort((a, b) =>
        BigInt(a.amountMinor) > BigInt(b.amountMinor)
          ? -1
          : BigInt(a.amountMinor) < BigInt(b.amountMinor)
            ? 1
            : a.id.localeCompare(b.id),
      ),
    outlets: properties.flatMap((p) =>
      p.outlets
        .filter((o) => !q.outletId || o.id === q.outletId)
        .map((o) => ({
          id: o.id,
          name: outletName(o.nameI18n),
          propertyName: p.name,
          completedOrders: selectedOrders
            .filter((r) => r.outletId === o.id)
            .reduce((n, r) => n + r._count._all, 0),
          completedOrderValueMinor: text(
            sum(
              selectedOrders.filter((r) => r.outletId === o.id),
              (r) => minor(r._sum.totalMinor),
            ),
          ),
          capturedMinor: text(
            sum(
              selectedCaptures.filter((r) => r.outletId === o.id),
              (r) => BigInt(r.amount),
            ),
          ),
          expenseMinor: text(
            sum(
              selectedExpenses.filter((r) => r.outletId === o.id),
              (r) => minor(r._sum.amountMinor),
            ),
          ),
        })),
    ),
    unallocatedExpenseMinor: text(
      sum(
        selectedExpenses.filter((r) => !r.outletId),
        (r) => minor(r._sum.amountMinor),
      ),
    ),
    cash: {
      closeoutCount: closeouts.reduce((n, r) => n + r._count._all, 0),
      varianceCount: closeouts
        .filter((r) => r.varianceMinor !== null && r.varianceMinor !== 0)
        .reduce((n, r) => n + r._count._all, 0),
      varianceMinor: text(sum(closeouts, (r) => minor(r.varianceMinor) * BigInt(r._count._all))),
      shortagesMinor: text(
        -sum(
          closeouts.filter((r) => (r.varianceMinor ?? 0) < 0),
          (r) => minor(r.varianceMinor) * BigInt(r._count._all),
        ),
      ),
      surplusesMinor: text(
        sum(
          closeouts.filter((r) => (r.varianceMinor ?? 0) > 0),
          (r) => minor(r.varianceMinor) * BigInt(r._count._all),
        ),
      ),
    },
    budgets: { total: totalBudgets, page, pageCount, pageSize, items: budgetItems },
  };
}
