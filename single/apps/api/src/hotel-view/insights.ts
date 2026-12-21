import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { SystemFinanceQuerySchema } from '@hotelqr/contracts';
import { z } from 'zod';
import { check, parse, owned, type Viewer } from './access.js';
import { dateRange, balances } from './dashboard.js';
import { collectSystemFinance } from '../superadmin/system-finance.js';
import { COMPLETED } from '../superadmin/system-overview.js';
import type { ManagerService } from '../manager/manager.service.js';
import { Temporal } from '@js-temporal/polyfill';

const filters = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    outlet: z.string().uuid().optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    unit: z.string().max(80).optional(),
    waived: z.enum(['true', 'false']).optional(),
    product: z.string().uuid().optional(),
    category: z.string().max(200).optional(),
  })
  .strict();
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
export async function insights(
  db: PrismaClient,
  manager: ManagerService,
  u: Viewer,
  p: string,
  kind: string,
  raw: unknown,
) {
  await check(db, u, p);
  const q = parse(filters, raw);
  const property = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: {
      id: true,
      name: true,
      timeZone: true,
      baseCurrency: true,
      outlets: { select: { id: true, nameI18n: true } },
    },
  });
  const outletId = q.outlet;
  if (outletId && !property.outlets.some((o) => o.id === outletId)) throw new NotFoundException();
  const currency = q.currency ?? property.baseCurrency;
  const scope = { propertyId: p, outletId };
  const w = dateRange(property.timeZone, q.from, q.to);
  const period = { gte: w.start, lt: w.end },
    dates = { gte: new Date(q.from), lte: new Date(q.to) };
  const order = { ...scope, isSynthetic: false, currency };
  const sql = Prisma.sql`o."propertyId"=${p} AND NOT o."isSynthetic" AND o.currency=${currency} ${outletId ? Prisma.sql`AND o."outletId"=${outletId}` : Prisma.empty}`;
  const done = Prisma.sql`${sql} AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${w.start} AND o."deliveredAt"<${w.end}`;
  const placed = Prisma.sql`${sql} AND o."placedAt">=${w.start} AND o."placedAt"<${w.end}`;
  const outletNames = new Map(
    property.outlets.map((o) => [
      o.id,
      (o.nameI18n as Record<string, string>).en ?? Object.values(o.nameI18n as object)[0],
    ]),
  );
  const pagination = { take: 100, skip: (q.page - 1) * 100 };
  const limit = Prisma.sql`LIMIT 100 OFFSET ${pagination.skip}`;
  const label = (id: string | null) => (id ? outletNames.get(id) : 'Property');
  switch (kind) {
    case 'finance':
    case 'portfolio': {
      const list = [property];
      if (kind === 'portfolio') {
        for (const id of await owned(db, u)) {
          if (id === p) continue;
          if (!(await check(db, u, id, true)).enabled) continue;
          list.push(
            await db.property.findUniqueOrThrow({
              where: { id },
              select: {
                id: true,
                name: true,
                timeZone: true,
                baseCurrency: true,
                outlets: { select: { id: true, nameI18n: true } },
              },
            }),
          );
        }
      }
      const args = parse(SystemFinanceQuerySchema, {
        from: q.from,
        to: q.to,
        currency,
        propertyId: kind === 'portfolio' ? undefined : p,
        outletId: kind === 'portfolio' ? undefined : outletId,
        budgetPage: q.page,
      });
      return db.$transaction((tx) => collectSystemFinance(tx, list, args, new Date()), {
        isolationLevel: 'RepeatableRead',
        timeout: 30000,
      });
    }
    case 'guest':
      return manager.getAnalytics(p, { from: q.from, to: q.to, outletId });
    case 'shift':
      if (!outletId) throw new BadRequestException('Select an outlet for the shift report.');
      return manager.getShiftReport(outletId, q.to);
    case 'people': {
      const activity =
        await db.$queryRaw`SELECT coalesce(u.name,'Guest / unassigned') AS name, count(*)::int AS orders,count(*) FILTER(WHERE o."cancelledAt" IS NOT NULL)::int AS cancellations,coalesce(sum(o."totalMinor") FILTER(WHERE o.status IN (${Prisma.join(COMPLETED)})),0)::float8 AS "completedMinor",round(avg(o."totalMinor") FILTER(WHERE o.status IN (${Prisma.join(COMPLETED)})))::float8 AS "averageMinor", round(avg(extract(epoch FROM (o."deliveredAt"-o."placedAt"))/60),1)::float8 AS "serviceMinutes",count(*) FILTER(WHERE EXISTS(SELECT 1 FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot"->'serviceCount'->>'waived'='true'))::int AS waived FROM orders o LEFT JOIN users u ON u.id=o."createdByStaff" WHERE ${placed} GROUP BY u.id,u.name ORDER BY 4 DESC`;
      const approvals =
        await db.$queryRaw`SELECT u.name AS staff,m.action,m.status,count(*)::int AS count,sum(m."amountMinor")::float8 AS "amountMinor" FROM manager_action_requests m JOIN orders o ON o.id=m."orderId" LEFT JOIN users u ON u.id=m."requestedBy" WHERE ${sql} AND m."requestedAt">=${w.start} AND m."requestedAt"<${w.end} GROUP BY u.id,u.name,m.action,m.status ORDER BY 4 DESC`;
      const shifts = await db.staffShift.findMany({
        where: { ...scope, startsAt: { lt: w.end }, endsAt: { gt: w.start } },
        select: { startsAt: true, endsAt: true, status: true, outletId: true, userId: true },
        orderBy: { startsAt: 'desc' },
        ...pagination,
      });
      const employees = await db.user.findMany({
        where: { id: { in: shifts.map((s) => s.userId) } },
        select: { id: true, name: true },
      });
      return {
        activity,
        approvals,
        shifts: shifts.map((s) => ({
          staff: employees.find((e) => e.id === s.userId)?.name,
          outlet: label(s.outletId),
          starts: s.startsAt,
          ends: s.endsAt,
          status: s.status,
        })),
      };
    }
    case 'cash': {
      const days = await db.businessDay.findMany({
        where: { ...scope, currency, businessDate: dates },
        orderBy: { openedAt: 'desc' },
        ...pagination,
        include: {
          tillShifts: {
            include: {
              collections: { select: { amountMinor: true } },
              payouts: { select: { amountMinor: true } },
            },
          },
        },
      });
      const names = await db.user.findMany({
        where: { id: { in: days.flatMap((d) => d.tillShifts.map((t) => t.cashierId)) } },
        select: { id: true, name: true },
      });
      const batches =
        await db.$queryRaw`SELECT f."businessDate" AS day,u.name AS cashier,d.terminal->>'name' AS terminal, f."receivedAt" AS received,CASE WHEN f.result IS NULL THEN 'Pending' WHEN f.result->>'resolved'='true' THEN 'Reviewed without posting' ELSE 'Reconciled' END AS status,(f.payload->>'baseline')::float8 AS "openingMinor",(f.payload->>'counted')::float8 AS "countedMinor",v.expected AS "expectedMinor",(f.payload->>'counted')::float8-v.expected AS "varianceMinor",jsonb_array_length(f.result->'rejected') AS rejected,f.result->>'reason' AS reason FROM pos_offline_finance f JOIN users u ON u.id=f."cashierId" LEFT JOIN staff_devices d ON d.id=f."deviceId" AND d."propertyId"=f."propertyId" CROSS JOIN LATERAL (SELECT (f.payload->>'baseline')::float8+coalesce(sum((entry->>'amount')::float8),0) AS expected FROM jsonb_array_elements(f.payload->'entries') entry WHERE entry->>'method'='cash_on_delivery') v WHERE f."propertyId"=${p} AND f."businessDate" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND f."outletId"=${outletId}` : Prisma.empty} ORDER BY f."receivedAt" DESC ${limit}`;
      return {
        businessDays: days.map((d) => ({
          outlet: label(d.outletId),
          day: d.businessDate.toISOString().slice(0, 10),
          status: d.status,
          openingMinor: d.openingFloatMinor,
          expectedMinor: d.expectedClosingCashMinor,
          countedMinor: d.countedClosingCashMinor,
          varianceMinor: d.varianceMinor,
          notes: d.closingNotes,
        })),
        cashiers: days.flatMap((d) =>
          d.tillShifts.map((t) => {
            const cash = t.collections.reduce((s, c) => s + c.amountMinor, 0),
              paid = t.payouts.reduce((s, c) => s + c.amountMinor, 0),
              expected = t.expectedMinor ?? t.openingMinor + cash - paid;
            return {
              cashier: names.find((n) => n.id === t.cashierId)?.name,
              outlet: label(d.outletId),
              register: t.registerName,
              opened: t.openedAt,
              closed: t.closedAt,
              openingMinor: t.openingMinor,
              receiptsMinor: cash,
              payoutsMinor: paid,
              expectedMinor: expected,
              countedMinor: t.countedMinor,
              varianceMinor: t.countedMinor === null ? null : t.countedMinor - expected,
            };
          }),
        ),
        offlineBatchesNGN: batches,
      };
    }
    case 'refunds':
      return {
        refunds: await db.payment.findMany({
          where: { order, currency, capturedAt: period, refundedAmountMinor: { gt: 0 } },
          select: {
            order: { select: { number: true, id: true } },
            status: true,
            method: true,
            capturedAt: true,
            amountMinor: true,
            refundedAmountMinor: true,
          },
          orderBy: { capturedAt: 'desc' },
          ...pagination,
        }),
      };
    case 'treasury': {
      const age =
        await db.$queryRaw`SELECT number,id AS "orderId",due::float8 AS "dueMinor","placedAt",floor(extract(epoch FROM (now() AT TIME ZONE 'UTC'-"placedAt"))/86400)::int AS "ageDays" FROM (${balances(sql)}) b WHERE due>0 ORDER BY "placedAt" ${limit}`;
      const settlements = await db.settlementLine.findMany({
        where: { outlet: { propertyId: p }, outletId, currency, createdAt: period },
        select: {
          provider: true,
          reference: true,
          amountMinor: true,
          paymentId: true,
          createdAt: true,
          outletId: true,
        },
        orderBy: { createdAt: 'desc' },
        ...pagination,
      });
      const payouts = await db.cashPayout.findMany({
        where: { order, createdAt: period },
        select: {
          amountMinor: true,
          createdAt: true,
          shift: { select: { registerName: true } },
          order: { select: { id: true, number: true } },
        },
        orderBy: { createdAt: 'desc' },
        ...pagination,
      });
      return {
        outstandingNow: age,
        statement: settlements.map(({ outletId, paymentId, ...s }) => ({
          match: paymentId ? 'Matched' : 'Review',
          outlet: label(outletId),
          ...s,
        })),
        payouts,
      };
    }
    case 'expenses': {
      const suppliers =
        await db.$queryRaw`SELECT coalesce(s.name,'No supplier') AS supplier,count(*)::int AS expenses,sum(e."amountMinor")::float8 AS "spentMinor" FROM expenses e LEFT JOIN suppliers s ON s.id=e."supplierId" WHERE e."propertyId"=${p} AND e.currency=${currency} AND e.status='approved' AND e."incurredOn" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND e."outletId"=${outletId}` : Prisma.empty} GROUP BY s.id,s.name ORDER BY 3 DESC`;
      const recurring = await db.recurringExpense.findMany({
        where: { ...scope, currency },
        select: { name: true, frequency: true, nextDueOn: true, isActive: true, amountMinor: true },
        orderBy: { nextDueOn: 'asc' },
        ...pagination,
      });
      return { suppliers, recurring };
    }
    case 'tax': {
      const rows = await db.order.groupBy({
        by: ['outletId', 'appliedVatRate', 'serviceChargeIsFixed'],
        where: { ...order, status: { in: COMPLETED }, deliveredAt: period },
        _sum: { serviceChargeMinor: true, taxMinor: true, totalMinor: true },
        _count: true,
      });
      const details =
        await db.$queryRaw`SELECT o.number,o.id AS "orderId",o."taxMinor",o."serviceChargeMinor",o."deliveredAt",coalesce(rule->>'unit',case when o."serviceChargeIsFixed" then 'fixed' else 'standard' end) AS kind,coalesce(rule->>'waived','false') AS waived,rule->>'units' AS units,rule->>'rateMinor' AS "unitRateMinor",rule->>'reason' AS reason FROM orders o LEFT JOIN LATERAL (SELECT i."menuItemSnapshot"->'serviceCount' AS rule FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot" ? 'serviceCount' LIMIT 1) x ON true WHERE ${done} ${q.unit ? Prisma.sql`AND coalesce(rule->>'unit',case when o."serviceChargeIsFixed" then 'fixed' else 'standard' end)=${q.unit} AND coalesce(rule->>'waived','false')=${q.waived ?? 'false'} AND (o."serviceChargeMinor">0 OR rule->>'waived'='true')` : Prisma.empty} ORDER BY o."deliveredAt" DESC,o.id ${limit}`;
      return {
        ...(!q.unit
          ? {
              rates: rows.map((r) => ({
                outlet: label(r.outletId),
                vat: r.appliedVatRate,
                fixed: r.serviceChargeIsFixed,
                orders: r._count,
                ...r._sum,
              })),
            }
          : {}),
        details,
      };
    }
    case 'destinations':
      return {
        sales:
          await db.$queryRaw`SELECT coalesce(r.number,t.label,'Pickup') AS destination,case when r.id is not null then 'Room' when t.id is not null then 'Table' else 'Pickup' end AS type,count(*)::int AS orders,sum(o."totalMinor")::float8 AS "salesMinor",o."outletId" AS outlet FROM orders o LEFT JOIN rooms r ON r.id=o."roomId" LEFT JOIN tables t ON t.id=o."tableId" WHERE ${done} GROUP BY r.id,r.number,t.id,t.label,o."outletId" ORDER BY 4 DESC ${limit}`,
      };
    case 'performance': {
      const sold = { ...order, status: { in: COMPLETED }, deliveredAt: period };
      const now = new Date();
      const prior = Temporal.PlainDate.from(q.from)
        .toZonedDateTime(property.timeZone)
        .subtract({ years: 1 });
      const priorEnd = Temporal.Instant.fromEpochMilliseconds(Math.min(+w.end, +now))
        .toZonedDateTimeISO(property.timeZone)
        .subtract({ years: 1 });
      const current = await db.order.aggregate({
        where: sold,
        _sum: { totalMinor: true, taxMinor: true, serviceChargeMinor: true, tipMinor: true },
        _count: true,
      });
      const prev = await db.order.aggregate({
        where: { ...sold, deliveredAt: { gte: w.priorStart, lt: w.priorEnd } },
        _sum: { totalMinor: true },
        _count: true,
      });
      const year = await db.order.aggregate({
        where: {
          ...sold,
          deliveredAt: {
            gte: new Date(prior.epochMilliseconds),
            lt: new Date(priorEnd.epochMilliseconds),
          },
        },
        _sum: { totalMinor: true },
        _count: true,
      });
      const expenses = await db.expense.aggregate({
        where: { ...scope, currency, status: 'approved', incurredOn: dates },
        _sum: { amountMinor: true },
      });
      const [lines] = await db.$queryRaw<
        { n: number; missing: number; cost: number }[]
      >`SELECT count(*)::int n,count(*) FILTER (WHERE cost IS NULL)::int missing,coalesce(sum(cost),0)::float8 cost FROM (SELECT CASE WHEN i."menuItemSnapshot"->>'costCurrency'=o.currency AND i."menuItemSnapshot"->>'costPriceMinor' ~ '^[0-9]+$' THEN (i."menuItemSnapshot"->>'costPriceMinor')::numeric*i.quantity END cost FROM order_items i JOIN orders o ON o.id=i."orderId" WHERE ${done} AND i.status NOT IN ('voided','cancelled','rejected','unavailable')) l`;
      const sum = current._sum;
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
      const captures = await db.payment.aggregate({
        where: {
          order,
          currency,
          capturedAt: period,
          status: {
            in: [
              'captured',
              'refunded',
              'partially_refunded',
              'refund_initiating',
              'refund_pending',
              'refund_unknown',
            ],
          },
        },
        _sum: { amountMinor: true, refundedAmountMinor: true },
      });
      const cash = await db.cashCollection.aggregate({
        where: { order, collectedAt: period },
        _sum: { amountMinor: true },
      });
      const payouts = await db.cashPayout.aggregate({
        where: { order, createdAt: period },
        _sum: { amountMinor: true },
      });
      const paid = captures._sum.amountMinor ?? 0,
        received = cash._sum.amountMinor ?? 0,
        refunds = captures._sum.refundedAmountMinor ?? 0,
        out = payouts._sum.amountMinor ?? 0;
      return {
        profitability: review,
        comparison: [
          { period: 'Selected', orders: current._count, salesMinor: review.salesMinor },
          { period: 'Previous period', orders: prev._count, salesMinor: prev._sum.totalMinor ?? 0 },
          { period: 'Previous year', orders: year._count, salesMinor: year._sum.totalMinor ?? 0 },
        ],
        reconciliation: {
          completedMinor: review.salesMinor,
          cashMinor: received,
          capturesMinor: paid,
          collectionsMinor: paid + received,
          collectionsLessSalesMinor: paid + received - review.salesMinor,
          refundBalanceMinor: refunds,
          payoutsMinor: out,
          netCashMinor: received - out,
          retainedCapturesMinor: paid - refunds,
        },
      };
    }
    case 'categories':
    case 'products': {
      const lines = Prisma.sql`SELECT i."outletMenuItemId",i.quantity,i."linePriceMinor",case when i."menuItemSnapshot"->>'costCurrency'=o.currency and i."menuItemSnapshot"->>'costPriceMinor' ~ '^[0-9]+$' then (i."menuItemSnapshot"->>'costPriceMinor')::numeric*i.quantity end AS cost FROM order_items i JOIN orders o ON o.id=i."orderId" WHERE ${done} AND i.status NOT IN ('voided','cancelled','rejected','unavailable')`;
      const cat = Prisma.sql`coalesce(c."nameI18n"->>'en','Uncategorised')`;
      const source = Prisma.sql`FROM menu_items m LEFT JOIN menu_categories c ON c.id=m."categoryId" LEFT JOIN outlet_menu_items om ON om."menuItemId"=m.id LEFT JOIN (${lines}) i ON i."outletMenuItemId"=om.id WHERE m."propertyId"=${p} ${outletId ? Prisma.sql`AND om."outletId"=${outletId}` : Prisma.empty}`;
      const metrics = Prisma.sql`coalesce(sum(i.quantity),0)::int AS sold,coalesce(sum(i."linePriceMinor"),0)::float8 AS "valueMinor",count(*) FILTER(WHERE i.quantity IS NOT NULL AND i.cost IS NULL)::int AS "missingCosts",case when count(i.cost)=count(i.quantity) then sum(i."linePriceMinor"-i.cost)::float8 end AS "priceLessCostMinor"`;
      if (kind === 'categories')
        return {
          categories:
            await db.$queryRaw`SELECT ${cat} AS category,${metrics} ${source} GROUP BY 1 ORDER BY 3 DESC`,
        };
      return {
        products:
          await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,m.sku,m.id AS "productId",${cat} AS category,m."isActive" AS active,${metrics} ${source} ${q.category ? Prisma.sql`AND ${cat}=${q.category}` : Prisma.empty} GROUP BY m.id,c.id ORDER BY 7 DESC,m.id`,
      };
    }
    case 'lines':
      return {
        bills:
          await db.$queryRaw`SELECT o.number,o.id AS "orderId",o."deliveredAt",i.quantity,i."linePriceMinor" FROM order_items i JOIN orders o ON o.id=i."orderId" JOIN outlet_menu_items om ON om.id=i."outletMenuItemId" WHERE ${done} AND om."menuItemId"=${parse(z.string().uuid(), q.product)} AND i.status NOT IN ('voided','cancelled','rejected','unavailable') ORDER BY o."deliveredAt" DESC,i.id ${limit}`,
      };
    case 'inventory': {
      const stocks =
        await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,b."locationKey" AS location,b."onHand",b.reserved,b."onHand"-b.reserved AS available,(b."onHand"::numeric*m."costPriceMinor")::float8 AS "valueMinor",v.used AS "grossIssues",CASE WHEN v.used>0 THEN round(greatest(0,b."onHand"-b.reserved)*${1 + (+dates.lte - +dates.gte) / 86400000}::numeric/v.used,1)::float8 END AS "estimatedDaysLeft" FROM stock_balances b JOIN menu_items m ON m.id=b."menuItemId" LEFT JOIN LATERAL (SELECT coalesce(-sum(s.quantity) FILTER(WHERE s.quantity<0),0)::int AS used FROM stock_movements s WHERE s."balanceId"=b.id AND s."createdAt">=${w.start} AND s."createdAt"<${w.end}) v ON true WHERE b."propertyId"=${p} AND m."stockTracked" ORDER BY available,b.id`;
      const movements =
        await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,b."locationKey" AS location,s.kind,s.quantity,s.reason,s."createdAt",u.name AS staff FROM stock_movements s JOIN stock_balances b ON b.id=s."balanceId" JOIN menu_items m ON m.id=b."menuItemId" LEFT JOIN users u ON u.id=s."actorId" WHERE s."propertyId"=${p} AND s."createdAt">=${w.start} AND s."createdAt"<${w.end} ORDER BY s."createdAt" DESC,s.id ${limit}`;
      return { stocks, movements };
    }
    case 'health': {
      const byOrder = { order, updatedAt: period };
      const [devices, printing, notifications, pms, invoices] = await Promise.all([
        db.staffDevice.findMany({
          where: { propertyId: p },
          select: { platform: true, seenAt: true, status: true, terminal: true },
          orderBy: { seenAt: 'desc' },
          ...pagination,
        }),
        db.printJob.groupBy({
          by: ['provider', 'status'],
          where: { ...scope, updatedAt: period },
          _count: true,
        }),
        db.notificationDelivery.groupBy({
          by: ['channel', 'status'],
          where: { ...scope, updatedAt: period },
          _count: true,
        }),
        db.pmsPosting.groupBy({ by: ['pmsVendor', 'status'], where: byOrder, _count: true }),
        db.firsInvoiceRecord.groupBy({ by: ['provider', 'status'], where: byOrder, _count: true }),
      ]);
      return {
        devices: devices.map(({ terminal, ...d }) => ({
          name: (terminal as { name?: string } | null)?.name ?? d.platform,
          ...d,
        })),
        printing,
        notifications,
        pms,
        invoices,
      };
    }

    default:
      throw new NotFoundException();
  }
}
