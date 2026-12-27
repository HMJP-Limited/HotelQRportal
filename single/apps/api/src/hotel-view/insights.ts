import { attributedStaff } from './dashboard.js';
import { series, project, safeChanges, type AuditRow } from './executive.js';
import { productCatalogueGroup } from '@hotelqr/contracts';
const str = (s: string) => '%' + s + '%';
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
    actor: z.string().trim().max(100).optional(),
    target: z.string().trim().max(100).optional(),
    action: z.string().trim().max(100).optional(),
    budget: z.string().uuid().optional(),
    bill: z.string().uuid().optional(),
    unit: z.string().max(80).optional(),
    waived: z.enum(['true', 'false']).optional(),
    product: z.string().uuid().optional(),
    category: z.string().max(200).optional(),
  })
  .strict();
import { hotelTrading } from '../finance/trading.js';
export { costReview } from '../finance/trading.js';
export async function insights(
  db: PrismaClient,
  manager: ManagerService,
  u: Viewer,
  p: string,
  kind: string,
  raw: unknown,
) {
  const opts = await check(db, u, p);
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
  const order = {
    ...scope,
    paymentMethod: { not: 'owner_internal' },
    isSynthetic: false,
    currency,
  };
  const sql = Prisma.sql`o."propertyId"=${p} AND NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal' AND o.currency=${currency} ${outletId ? Prisma.sql`AND o."outletId"=${outletId}` : Prisma.empty}`;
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
    case 'largeBills': {
      if (!opts.highBill) return { orders: [] };
      return {
        orders:
          await db.$queryRaw`SELECT o.number,o.id AS "orderId",o."placedAt",o.status,o.net_total AS "totalMinor",u.name AS staff FROM financial_orders o LEFT JOIN users u ON u.id=${attributedStaff} WHERE ${placed} AND o.net_total>=${opts.highBill * 100} ORDER BY o.net_total DESC,o.id ${limit}`,
      };
    }
    case 'hospitality': {
      const services =
        await db.$queryRaw`SELECT r.type,r."locationLabel" AS destination,t."nameI18n"->>'en' outlet,r.quantity,r.status,coalesce(r.routed,r."serviceTeam") team,u.name AS staff,r."createdAt",r."requestedFor",r."claimedAt",r."escalatedAt",r."completedAt",r."completionNote",i."linePriceMinor" AS "chargeMinor",o.number,o.id AS "orderId" FROM service_requests r JOIN outlets t ON t.id=r."outletId" LEFT JOIN users u ON u.id=r."assignedStaffId" LEFT JOIN order_items i ON i.id=r."paidItemId" LEFT JOIN active_orders o ON o.id=i."orderId" AND o."propertyId"=r."propertyId" WHERE r."propertyId"=${p} AND r."createdAt">=${w.start} AND r."createdAt"<${w.end} AND (i.id IS NULL OR (o.currency=${currency} AND NOT o."isSynthetic")) ${outletId ? Prisma.sql`AND r."outletId"=${outletId}` : Prisma.empty} ORDER BY r."createdAt" DESC,r.id ${limit}`;
      const breakfast =
        await db.$queryRaw`SELECT r.number AS room,b."serviceDate" AS day,e->>'status' AS status,e->>'mode' AS mode,e->>'pending' AS pending,o.id AS "orderId",o.number FROM breakfast_register b JOIN rooms r ON r.id=b."roomId" CROSS JOIN LATERAL jsonb_array_elements(b.entries) WITH ORDINALITY x(e,n) LEFT JOIN active_orders o ON o.id=e->>'orderId' AND o."propertyId"=b."propertyId" WHERE b."propertyId"=${p} AND b."serviceDate" BETWEEN ${dates.gte} AND ${dates.lte} AND (o.id IS NULL OR (NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal' AND o.currency=${currency})) ${outletId ? Prisma.sql`AND o."outletId"=${outletId}` : Prisma.empty} ORDER BY 2 DESC,r.id,n ${limit}`;
      return { services, breakfast };
    }
    case 'scores': {
      const staff =
        await db.$queryRaw`WITH activity AS (SELECT ${attributedStaff} uid, 'Order taker' task,o.* FROM active_orders o WHERE ${placed} UNION ALL SELECT o."claimedByStaff",'Delivery',o.* FROM active_orders o WHERE ${sql} AND o."claimedAt">=${w.start} AND o."claimedAt"<${w.end}) SELECT u.name staff,a.task,count(*)::int orders,count(a."deliveredAt")::int delivered,count(a."cancelledAt")::int cancelled,round(avg(extract(epoch from (a."deliveredAt"-case when task='Delivery' then a."claimedAt" else a."placedAt" end))/60),1)::float8 AS "averageMinutes",sum(a."totalMinor") filter(where a."deliveredAt" IS NOT NULL)::float8 AS "completedMinor" FROM activity a JOIN users u ON u.id=a.uid GROUP BY u.id,u.name,a.task ORDER BY 3 DESC,u.id,a.task ${limit}`;
      const interventions =
        await db.$queryRaw`SELECT u.name staff,a.action,count(*)::int events,count(distinct o.id)::int bills,sum(abs((a.after->>'totalMinor')::numeric-(a.before->>'totalMinor')::numeric))::float8 AS "absoluteChangeMinor" FROM audit_logs a JOIN active_orders o ON o.id=a."targetId" JOIN users u ON u.id=a."actorId" WHERE ${sql} AND a."propertyId"=${p} AND a.action IN ('order.unpaid_edited','order.service_charge_waived') AND a."createdAt">=${w.start} AND a."createdAt"<${w.end} GROUP BY u.id,u.name,a.action ORDER BY 3 DESC,u.id,a.action ${limit}`;
      return { staff, interventions };
    }
    case 'supply': {
      const suppliers =
        await db.$queryRaw`SELECT coalesce(s.name,'No supplier') AS supplier,e.status,count(*)::int expenses,sum(e."amountMinor")::float8 AS "amountMinor" FROM expenses e LEFT JOIN suppliers s ON s.id=e."supplierId" WHERE e."propertyId"=${p} AND e.currency=${currency} AND e."incurredOn" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND e."outletId"=${outletId}` : Prisma.empty} GROUP BY s.id,s.name,e.status ORDER BY 4 DESC,s.id,e.status ${limit}`;
      // Reverse all movements after the period before reconstructing opening and closing units.
      const balancesByLocation = await db.$queryRaw`WITH changes AS (
      SELECT m."baseNameI18n"->>'en' AS product,coalesce(t."nameI18n"->>'en',b."locationKey") AS location,b.id,b."onHand",s."createdAt",s.quantity,s."reservedDelta",b."onHand"-b.reserved-coalesce(sum(s.quantity-s."reservedDelta") OVER(PARTITION BY b.id ORDER BY s."createdAt" DESC,s.id DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS available
      FROM stock_balances b JOIN menu_items m ON m.id=b."menuItemId" LEFT JOIN outlets t ON t.id=b."locationKey" LEFT JOIN stock_movements s ON s."balanceId"=b.id AND s."createdAt">=${w.start} WHERE b."propertyId"=${p} AND m."stockTracked" ${outletId ? Prisma.sql`AND b."locationKey"=${outletId}` : Prisma.empty})
      SELECT product,location,("onHand"-coalesce(sum(quantity),0))::float8 AS opening,coalesce(sum(quantity) FILTER(WHERE "createdAt"<${w.end}),0)::float8 AS movement,("onHand"-coalesce(sum(quantity) FILTER(WHERE "createdAt">=${w.end}),0))::float8 AS closing,count(*) FILTER (WHERE "createdAt"<${w.end} AND available<=0 AND available-quantity+"reservedDelta">0)::int AS "stockOuts",max("createdAt") FILTER(WHERE "createdAt"<${w.end} AND available<=0 AND available-quantity+"reservedDelta">0) AS "lastStockOut" FROM changes GROUP BY id,product,location,"onHand" ORDER BY 6 DESC,product,id ${limit}`;
      return { suppliers, balancesByLocation };
    }
    case 'prices': {
      const changes =
        await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,t."nameI18n"->>'en' outlet,u.name staff,a."createdAt",coalesce(b->>'priceOverrideMinor',b->>'priceMinor')::float8 AS "beforeMinor",coalesce(c->>'priceOverrideMinor',c->>'priceMinor')::float8 AS "afterMinor",c->>'isAvailable' AS available FROM audit_logs a JOIN menu_items m ON m.id=a."targetId" LEFT JOIN users u ON u.id=a."actorId" CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.after->'outlets',jsonb_build_array(a.after))) c LEFT JOIN LATERAL jsonb_array_elements(coalesce(a.before->'outlets',jsonb_build_array(a.before))) b ON b->>'outletId'=c->>'outletId' JOIN outlets t ON t.id=c->>'outletId' WHERE a."propertyId"=${p} AND t."propertyId"=${p} AND a.action IN ('catalog.workspace.updated','catalog.outlet.override.updated') AND a."createdAt">=${w.start} AND a."createdAt"<${w.end} AND coalesce(c->>'currency',${property.baseCurrency})=${currency} AND (coalesce(b->>'priceOverrideMinor',b->>'priceMinor') IS DISTINCT FROM coalesce(c->>'priceOverrideMinor',c->>'priceMinor') OR b->>'isAvailable' IS DISTINCT FROM c->>'isAvailable') ${outletId ? Prisma.sql`AND t.id=${outletId}` : Prisma.empty} ORDER BY a."createdAt" DESC,a.id,t.id ${limit}`;
      return { changes };
    }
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
        await db.$queryRaw`SELECT coalesce(u.name,'Guest / unassigned') AS name, count(*)::int AS orders,count(*) FILTER(WHERE o."cancelledAt" IS NOT NULL)::int AS cancellations,coalesce(sum(o.net_total) FILTER(WHERE o.status IN (${Prisma.join(COMPLETED)})),0)::float8 AS "completedMinor",round(avg(o.net_total) FILTER(WHERE o.status IN (${Prisma.join(COMPLETED)})))::float8 AS "averageMinor", round(avg(extract(epoch FROM (o."deliveredAt"-o."placedAt"))/60),1)::float8 AS "serviceMinutes",count(*) FILTER(WHERE EXISTS(SELECT 1 FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot"->'serviceCount'->>'waived'='true'))::int AS waived FROM financial_orders o LEFT JOIN users u ON u.id=${attributedStaff} WHERE ${placed} GROUP BY u.id,u.name ORDER BY 4 DESC`;
      const approvals =
        await db.$queryRaw`SELECT u.name AS staff,m.action,m.status,count(*)::int AS count,sum(m."amountMinor")::float8 AS "amountMinor" FROM manager_action_requests m JOIN active_orders o ON o.id=m."orderId" LEFT JOIN users u ON u.id=m."requestedBy" WHERE ${sql} AND m."requestedAt">=${w.start} AND m."requestedAt"<${w.end} GROUP BY u.id,u.name,m.action,m.status ORDER BY 4 DESC`;
      const shifts = await db.staffShift.findMany({
        where: { ...scope, startsAt: { lt: w.end }, endsAt: { gt: w.start } },
        select: { startsAt: true, endsAt: true, status: true, outletId: true, userId: true },
        orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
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
        await db.$queryRaw`SELECT f."businessDate" AS day,u.name AS cashier,d.terminal->>'name' AS terminal, f."receivedAt" AS received,CASE WHEN f.result IS NULL THEN 'Pending' WHEN f.result->>'resolved'='true' THEN 'Reviewed without posting' ELSE 'Reconciled' END AS status,(f.payload->>'baseline')::float8 AS "openingMinor",(f.payload->>'counted')::float8 AS "countedMinor",v.expected AS "expectedMinor",(f.payload->>'counted')::float8-v.expected AS "varianceMinor",jsonb_array_length(f.result->'rejected') AS rejected,f.result->>'reason' AS reason FROM pos_offline_finance f JOIN users u ON u.id=f."cashierId" LEFT JOIN staff_devices d ON d.id=f."deviceId" AND d."propertyId"=f."propertyId" CROSS JOIN LATERAL (SELECT (f.payload->>'baseline')::float8+coalesce(sum((entry->>'amount')::float8),0) AS expected FROM jsonb_array_elements(f.payload->'entries') entry WHERE entry->>'method'='cash_on_delivery') v WHERE f."propertyId"=${p} AND f."businessDate" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND f."outletId"=${outletId}` : Prisma.empty} ORDER BY f."receivedAt" DESC,f.id ${limit}`;
      return {
        businessDays: days.map((d) => ({
          businessDayId: d.id,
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
        await db.$queryRaw`SELECT number,id AS "orderId",due::float8 AS "dueMinor","placedAt",floor(extract(epoch FROM (now() AT TIME ZONE 'UTC'-"placedAt"))/86400)::int AS "ageDays" FROM (${balances(sql)}) b WHERE due>0 ORDER BY "placedAt",id ${limit}`;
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
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
        orderBy: [{ nextDueOn: 'asc' }, { id: 'asc' }],
        ...pagination,
      });
      const daily =
        await db.$queryRaw`SELECT e."incurredOn"::date AS day,sum(e."amountMinor")::float8 AS "spentMinor" FROM expenses e WHERE e."propertyId"=${p} AND e.currency=${currency} AND e.status='approved' AND e."incurredOn" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND e."outletId"=${outletId}` : Prisma.empty} GROUP BY 1 ORDER BY 1`;
      const ledger = await expenseRows(db, p, currency, dates, pagination, outletId);
      const categories =
        await db.$queryRaw`SELECT c.name AS category,count(*)::int entries,sum(e."amountMinor")::float8 AS "spentMinor" FROM expenses e JOIN expense_categories c ON c.id=e."categoryId" WHERE e."propertyId"=${p} AND e.currency=${currency} AND e.status='approved' AND e."incurredOn" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND e."outletId"=${outletId}` : Prisma.empty} GROUP BY c.id,c.name ORDER BY 3 DESC`;
      return { categories, suppliers, recurring, daily, ledger };
    }
    case 'budget': {
      const budget = await db.budget.findFirst({
        where: { id: parse(z.string().uuid(), q.budget), propertyId: p, currency, outletId },
      });
      if (!budget) throw new NotFoundException();
      const ledger = await expenseRows(
        db,
        p,
        currency,
        { gte: budget.periodStart, lte: budget.periodEnd },
        pagination,
        budget.outletId ?? undefined,
        budget.categoryId ?? undefined,
      );
      return {
        name: budget.name,
        from: budget.periodStart.toISOString().slice(0, 10),
        to: budget.periodEnd.toISOString().slice(0, 10),
        amountMinor: budget.amountMinor,
        ledger,
      };
    }
    case 'tax': {
      const rows = await db.$queryRaw<
        {
          outletId: string;
          appliedVatRate: number | null;
          serviceChargeIsFixed: boolean;
          _count: number;
          _sum: Record<string, number>;
        }[]
      >`
        SELECT o."outletId",o."appliedVatRate",o."serviceChargeIsFixed",count(*)::int AS _count,
        jsonb_build_object('serviceChargeMinor',sum(net_service),'taxMinor',sum(net_tax),'totalMinor',sum(net_total)) AS _sum
        FROM financial_orders o WHERE ${done} GROUP BY 1,2,3`;
      const details =
        await db.$queryRaw`SELECT o.number,o.id AS "orderId",o.net_tax AS "taxMinor",o.net_service AS "serviceChargeMinor",o."deliveredAt",coalesce(rule->>'unit',case when o."serviceChargeIsFixed" then 'fixed' else 'standard' end) AS kind,coalesce(rule->>'waived','false') AS waived,rule->>'units' AS units,rule->>'rateMinor' AS "unitRateMinor",rule->>'reason' AS reason FROM financial_orders o LEFT JOIN LATERAL (SELECT i."menuItemSnapshot"->'serviceCount' AS rule FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot" ? 'serviceCount' LIMIT 1) x ON true WHERE ${done} ${q.unit ? Prisma.sql`AND coalesce(rule->>'unit',case when o."serviceChargeIsFixed" then 'fixed' else 'standard' end)=${q.unit} AND coalesce(rule->>'waived','false')=${q.waived ?? 'false'} AND (o.net_service>0 OR rule->>'waived'='true')` : Prisma.empty} ORDER BY o."deliveredAt" DESC,o.id ${limit}`;
      const accountability =
        await db.$queryRaw`SELECT o."outletId" AS outlet,coalesce(u.name,'No waiver recorded') AS staff,count(*)::int bills,sum(o.net_service)::float8 AS "chargedMinor",sum(CASE WHEN rule->>'waived'='true' THEN COALESCE((rule->>'units')::numeric*(rule->>'rateMinor')::numeric,0) ELSE 0 END)::float8 AS "waivedMinor",count(*) FILTER(WHERE a."actorId" IS NOT NULL)::int AS waivers FROM financial_orders o LEFT JOIN LATERAL(SELECT i."menuItemSnapshot"->'serviceCount' AS rule FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot" ? 'serviceCount' LIMIT 1) r ON true LEFT JOIN LATERAL(SELECT l."actorId" FROM audit_logs l WHERE l."targetId"=o.id AND l."propertyId"=${p} AND l.action='order.service_charge_waived' ORDER BY l."createdAt" DESC LIMIT 1) a ON true LEFT JOIN users u ON u.id=a."actorId" WHERE ${done} GROUP BY 1,2`;
      return {
        ...(!q.unit
          ? {
              accountability,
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
        unpaidBills:
          q.unit || q.waived
            ? []
            : await db.$queryRaw`SELECT o.number,o.id AS "orderId",o.net_tax AS "taxMinor",o.net_service AS "serviceChargeMinor",b.due::float8 AS "billBalanceMinor" FROM (${balances(done)}) b JOIN financial_orders o ON o.id=b.id WHERE b.due>0 ORDER BY b.due DESC,o.id ${limit}`,
      };
    }
    case 'destinations':
      return {
        sales:
          await db.$queryRaw`SELECT coalesce(r.number,t.label,'Pickup') AS destination,case when r.id is not null then 'Room' when t.id is not null then 'Table' else 'Pickup' end AS type,count(*)::int AS orders,sum(o.net_total)::float8 AS "salesMinor",o."outletId" AS outlet FROM financial_orders o LEFT JOIN rooms r ON r.id=o."roomId" LEFT JOIN tables t ON t.id=o."tableId" WHERE ${done} GROUP BY r.id,r.number,t.id,t.label,o."outletId" ORDER BY 4 DESC,o."outletId",r.id,t.id ${limit}`,
      };
    case 'trends': {
      const days = await db.$queryRaw<{ day: string; salesMinor: number; orders: number }[]>`
        SELECT to_char(o."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${property.timeZone},'YYYY-MM-DD') AS day,sum(o.net_total)::float8 AS "salesMinor",count(*)::int AS orders FROM financial_orders o WHERE ${done} GROUP BY 1 ORDER BY 1`;
      const daily = series(q.from, q.to, days);
      const hourly =
        await db.$queryRaw`SELECT extract(isodow from stamp)::int AS weekday,extract(hour from stamp)::int AS hour,sum(amount)::float8 AS "salesMinor",count(*)::int AS orders FROM (SELECT o."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${property.timeZone} AS stamp,o.net_total amount FROM financial_orders o WHERE ${done}) t GROUP BY 1,2 ORDER BY 1,2`;
      const list = await db.$queryRaw<
        { outlet: string; salesMinor: number; orders: number }[]
      >`SELECT o."outletId" outlet,sum(o.net_total)::float8 AS "salesMinor",count(*)::int AS orders FROM financial_orders o WHERE ${done} GROUP BY 1 ORDER BY 2 DESC`;
      const total = list.reduce((a, b) => a + b.salesMinor, 0);
      const history = await db.$queryRaw<
        { day: string; salesMinor: number; orders: number }[]
      >`SELECT to_char(o."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${property.timeZone},'YYYY-MM-DD') AS day,sum(o.net_total)::float8 AS "salesMinor",count(*)::int AS orders FROM financial_orders o WHERE ${sql} AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${new Date(+w.end - 405 * 86400000)} AND o."deliveredAt"<${w.end} GROUP BY 1 ORDER BY 1`;
      const today = Temporal.PlainDate.from(q.to);
      const comparison = [0, 1, 7, 28].map((offset) => {
        const d = today.subtract({ days: offset }).toString();
        return { day: d, salesMinor: history.find((r) => r.day === d)?.salesMinor ?? 0 };
      });
      return {
        comparison,
        outlets: list.map((r) => ({
          ...r,
          name: label(r.outlet),
          shareRate: total ? r.salesMinor / total : null,
        })),
        forecast: project(history, q.to),
        daily,
        hourly,
      };
    }
    case 'exceptions': {
      const risks =
        await db.$queryRaw`SELECT coalesce(u.name,'Unassigned') staff,a.action,count(*)::int AS events,count(distinct o.id)::int AS bills FROM audit_logs a JOIN active_orders o ON a."targetId"=o.id AND a."targetType"='order' LEFT JOIN users u ON u.id=a."actorId" WHERE ${sql} AND a."propertyId"=${p} AND a."createdAt">=${w.start} AND a."createdAt"<${w.end} AND a.action ~ '(waiv|cancel|refund|discount|edit|void|compensat)' GROUP BY u.id,u.name,a.action ORDER BY 3 DESC`;
      const changes =
        await db.$queryRaw`SELECT o.id AS "orderId",o.number,a.action,u.name AS staff,a.reason,a."createdAt",a.before->>'totalMinor' AS "beforeMinor",a.after->>'totalMinor' AS "afterMinor" FROM audit_logs a JOIN active_orders o ON a."targetId"=o.id AND a."targetType"='order' LEFT JOIN users u ON u.id=a."actorId" WHERE ${sql} AND a."propertyId"=${p} AND a."createdAt">=${w.start} AND a."createdAt"<${w.end} AND a.action ~ '(waiv|cancel|refund|discount|edit|void|compensat)' ORDER BY a."createdAt" DESC,a.id ${limit}`;
      const cancelled =
        await db.$queryRaw`SELECT o.id AS "orderId",o.number,o."totalMinor",o."cancelledAt",o."cancelReason",u.name AS staff FROM active_orders o LEFT JOIN LATERAL (SELECT e."actorId" FROM order_events e WHERE e."orderId"=o.id AND e."toStatus"='cancelled' ORDER BY e.revision DESC LIMIT 1) event ON true LEFT JOIN users u ON u.id=event."actorId" WHERE ${sql} AND o."cancelledAt">=${w.start} AND o."cancelledAt"<${w.end} ORDER BY o."cancelledAt" DESC,o.id ${limit}`;
      return { risks, changes, cancelled };
    }
    case 'evidence': {
      const verification =
        await db.$queryRaw`SELECT o.number,o.id AS "orderId",a."createdAt",coalesce(t.method,a.after->>'method') method,u.name AS staff,a.after->>'amountMinor' AS "amountMinor",a.after->>'verifiedBy' AS verification,right(coalesce(t."providerTransactionId",a.after->>'reference'),4) AS "referenceSuffix",a.after->>'method' AS "originalMethod" FROM audit_logs a JOIN active_orders o ON a."targetId"=o.id LEFT JOIN payments t ON t.id=a.after->>'paymentId' AND t."orderId"=o.id AND t.provider='hotel_manual' LEFT JOIN users u ON u.id=a."actorId" WHERE ${sql} AND a."propertyId"=${p} AND a."targetType"='order' AND a.action='manual.payment.confirmed' AND a."createdAt">=${w.start} AND a."createdAt"<${w.end} ORDER BY a."createdAt" DESC,a.id ${limit}`;
      const providers =
        await db.$queryRaw`SELECT t.provider,t.method,t.status,count(*)::int AS payments,sum(t."amountMinor")::float8 AS "amountMinor",sum(t."refundedAmountMinor")::float8 AS "refundMinor" FROM payments t JOIN active_orders o ON t."orderId"=o.id WHERE ${sql} AND t.currency=${currency} AND t."createdAt">=${w.start} AND t."createdAt"<${w.end} GROUP BY 1,2,3 ORDER BY 4 DESC`;
      const unmatched =
        await db.$queryRaw`SELECT o.number,o.id AS "orderId",t.provider,t.method,t."capturedAt",t."amountMinor",t."refundedAmountMinor",floor(extract(epoch FROM (now() AT TIME ZONE 'UTC'-t."capturedAt"))/86400)::int AS "daysSinceCapture" FROM payments t JOIN active_orders o ON t."orderId"=o.id WHERE ${sql} AND t.currency=${currency} AND t."capturedAt">=${w.start} AND t."capturedAt"<${w.end} AND NOT EXISTS(SELECT 1 FROM settlement_lines sl WHERE sl."paymentId"=t.id AND sl."outletId"=o."outletId") ORDER BY t."capturedAt",t.id ${limit}`;
      const postings =
        await db.$queryRaw`SELECT o.number,o.id AS "orderId",t."pmsVendor",t.status,t.attempts,t."amountMinor",t."updatedAt" FROM pms_postings t JOIN active_orders o ON t."orderId"=o.id WHERE ${sql} AND t."updatedAt">=${w.start} AND t."updatedAt"<${w.end} ORDER BY t."updatedAt" DESC,t.id ${limit}`;
      return { providers, verification, unmatched, postings };
    }
    case 'accountability': {
      const terms = [
        q.actor
          ? Prisma.sql`AND (u.name ILIKE ${str(q.actor)} OR a."actorId"=${q.actor})`
          : Prisma.empty,
        q.target
          ? Prisma.sql`AND (a."targetId"=${q.target} OR a."targetType" ILIKE ${str(q.target)} OR o.number ILIKE ${str(q.target)})`
          : Prisma.empty,
        q.action ? Prisma.sql`AND a.action ILIKE ${str(q.action)}` : Prisma.empty,
      ];
      const logs = await db.$queryRaw<
        AuditRow[]
      >`SELECT a."createdAt",a.action,a."actorType",u.name staff,a."actorId" actor,a."targetType",a."targetId" target,a.reason,a.before,a.after,o.number,o.id AS "orderId" FROM audit_logs a LEFT JOIN users u ON u.id=a."actorId" LEFT JOIN active_orders o ON o.id=a."targetId" AND o."propertyId"=a."propertyId" AND a."targetType"='order' WHERE a."propertyId"=${p} AND a."createdAt">=${w.start} AND a."createdAt"<${w.end} ${Prisma.join(terms, ' ')} ${outletId ? Prisma.sql`AND (o."outletId"=${outletId} OR a.after->>'outletId'=${outletId} OR a.before->>'outletId'=${outletId})` : Prisma.empty} ORDER BY a."createdAt" DESC,a.id ${limit}`;
      return { events: logs.map(safeChanges) };
    }
    case 'timeline': {
      const id = parse(z.string().uuid(), q.bill);
      const record = await db.order.findFirst({
        where: { ...order, id },
        select: { number: true, totalMinor: true, status: true, placedAt: true },
      });
      if (!record) throw new NotFoundException();
      const log = await db.$queryRaw<
        AuditRow[]
      >`SELECT a."createdAt",a.action,u.name AS staff,a.reason,a.before,a.after FROM audit_logs a LEFT JOIN users u ON u.id=a."actorId" WHERE a."propertyId"=${p} AND a."targetId"=${id} AND a."targetType"='order'`;
      const events = await db.$queryRaw<
        { createdAt: Date }[]
      >`SELECT e."createdAt",e."toStatus" action,u.name AS staff,e."fromStatus" AS previous,e.revision FROM order_events e LEFT JOIN users u ON u.id=e."actorId" WHERE e."orderId"=${id} UNION ALL SELECT coalesce(t."capturedAt",t."createdAt"),t.method||' · '||t.status,null,t.provider,null FROM payments t WHERE t."orderId"=${id}`;
      return {
        record,
        timeline: [...events, ...log.map(safeChanges)].sort((a, b) => +a.createdAt - +b.createdAt),
      };
    }
    case 'operations': {
      const staff =
        await db.$queryRaw`SELECT u.name staff,count(*)::int AS deliveries,round(avg(extract(epoch FROM (o."deliveredAt"-o."outAt"))/60),1)::float8 AS "deliveryMinutes",sum(o.net_total)::float8 AS "salesMinor" FROM financial_orders o JOIN users u ON u.id=o."claimedByStaff" WHERE ${done} GROUP BY u.id,u.name ORDER BY 2 DESC`;
      const preparation =
        await db.$queryRaw`SELECT o."outletId" AS outlet,count(*)::int orders,round(avg(extract(epoch FROM (o."readyAt"-o."acceptedAt"))/60),1)::float8 AS "prepMinutes",round(avg(extract(epoch FROM (o."deliveredAt"-o."placedAt"))/60),1)::float8 AS "serviceMinutes" FROM active_orders o WHERE ${done} GROUP BY 1`;
      const handover =
        await db.$queryRaw`SELECT o.number,o.id AS "orderId",o.status,o."placedAt",o.net_total AS "totalMinor",u.name AS runner FROM financial_orders o LEFT JOIN users u ON u.id=o."claimedByStaff" WHERE ${sql} AND o.status IN ('placed','accepted','preparing','ready','out_for_delivery') ORDER BY o."placedAt",o.id ${limit}`;
      return { staff, preparation, handover };
    }
    case 'variance': {
      const variance =
        await db.$queryRaw`SELECT u.name cashier,t."registerName",count(*)::int shifts,sum(t."countedMinor"-t."expectedMinor")::float8 AS "varianceMinor",sum(greatest(t."expectedMinor"-t."countedMinor",0))::float8 AS "shortageMinor",count(*) FILTER(WHERE t."countedMinor"<t."expectedMinor")::int AS "shortShifts" FROM till_shifts t JOIN business_days b ON b.id=t."businessDayId" JOIN users u ON u.id=t."cashierId" WHERE b."propertyId"=${p} AND b.currency=${currency} AND b."businessDate" BETWEEN ${dates.gte} AND ${dates.lte} AND t."closedAt" IS NOT NULL ${outletId ? Prisma.sql`AND b."outletId"=${outletId}` : Prisma.empty} GROUP BY u.id,u.name,t."registerName" ORDER BY 4`;
      return { variance };
    }

    case 'performance': {
      const now = new Date();
      const prior = Temporal.PlainDate.from(q.from)
        .toZonedDateTime(property.timeZone)
        .subtract({ years: 1 });
      const priorEnd = Temporal.Instant.fromEpochMilliseconds(Math.min(+w.end, +now))
        .toZonedDateTimeISO(property.timeZone)
        .subtract({ years: 1 });
      const comparison = async (from: Date, through: Date) => {
        const [row] = await db.$queryRaw<{ orders: number; amount: number }[]>`
          SELECT count(*)::int orders,coalesce(sum(net_total),0)::float8 amount FROM financial_orders o
          WHERE ${sql} AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${from} AND o."deliveredAt"<${through}`;
        return { _count: row!.orders, _sum: { totalMinor: row!.amount } };
      };
      const prev = await comparison(w.priorStart, w.priorEnd);
      const year = await comparison(
        new Date(prior.epochMilliseconds),
        new Date(priorEnd.epochMilliseconds),
      );
      const review = await hotelTrading(db, p, property.timeZone, currency, q.from, q.to, outletId);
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
      const [bank] = await db.$queryRaw<
        { feesMinor: number; bankedMinor: number }[]
      >`SELECT coalesce(sum((a.after->>'amountMinor')::numeric) FILTER(WHERE a.after->>'kind'='fee'),0)::float8 AS "feesMinor",coalesce(sum((a.after->>'amountMinor')::numeric) FILTER(WHERE a.after->>'kind'='deposit'),0)::float8 AS "bankedMinor" FROM audit_logs a JOIN business_days b ON b.id=a."targetId" WHERE a."propertyId"=${p} AND a.action='owner.bank.recorded' AND b.currency=${currency} AND b."businessDate" BETWEEN ${dates.gte} AND ${dates.lte} ${outletId ? Prisma.sql`AND b."outletId"=${outletId}` : Prisma.empty}`;
      return {
        profitability: review,
        comparison: [
          { period: 'Selected', orders: review.orders, salesMinor: review.salesMinor },
          { period: 'Previous period', orders: prev._count, salesMinor: prev._sum.totalMinor ?? 0 },
          { period: 'Previous year', orders: year._count, salesMinor: year._sum.totalMinor ?? 0 },
        ],
        reconciliation: {
          ...bank,
          retainedAfterFeesMinor: paid - refunds - (bank?.feesMinor ?? 0),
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
      const lines = Prisma.sql`SELECT i."outletMenuItemId",i.quantity,i."linePriceMinor",case when i."menuItemSnapshot"->>'costCurrency'=o.currency and i."menuItemSnapshot"->>'costPriceMinor' ~ '^[0-9]+$' then (i."menuItemSnapshot"->>'costPriceMinor')::numeric*i.quantity end AS cost FROM order_items i JOIN active_orders o ON o.id=i."orderId" WHERE ${done} AND i.status NOT IN ('voided','cancelled','rejected','unavailable')`;
      const cat = Prisma.sql`coalesce(c."nameI18n"->>'en','Uncategorised')`;
      const source = Prisma.sql`FROM menu_items m LEFT JOIN menu_categories c ON c.id=m."categoryId" LEFT JOIN outlet_menu_items om ON om."menuItemId"=m.id LEFT JOIN (${lines}) i ON i."outletMenuItemId"=om.id WHERE m."propertyId"=${p} ${outletId ? Prisma.sql`AND om."outletId"=${outletId}` : Prisma.empty}`;
      const metrics = Prisma.sql`coalesce(sum(i.quantity),0)::int AS sold,coalesce(sum(i."linePriceMinor"),0)::float8 AS "valueMinor",count(*) FILTER(WHERE i.quantity IS NOT NULL AND i.cost IS NULL)::int AS "missingCosts",case when count(i.cost)=count(i.quantity) then sum(i."linePriceMinor"-i.cost)::float8 end AS "priceLessCostMinor"`;
      if (kind === 'categories')
        return {
          categories:
            await db.$queryRaw`SELECT ${cat} AS category,${metrics} ${source} GROUP BY 1 ORDER BY 3 DESC`,
        };
      const rows = await db.$queryRaw<
        { sku: string; sourceData: unknown; product: string }[]
      >`SELECT m."baseNameI18n"->>'en' AS product,m.sku,m."sourceData",m.id AS "productId",${cat} AS category,m."isActive" AS active,${metrics} ${source} ${q.category ? Prisma.sql`AND ${cat}=${q.category}` : Prisma.empty} GROUP BY m.id,c.id ORDER BY 8 DESC,m.id`;
      return {
        products: rows.map(({ sourceData, ...row }) => ({
          ...row,
          menu: productCatalogueGroup({ sku: row.sku, sourceData }),
        })),
      };
    }
    case 'lines':
      return {
        bills:
          await db.$queryRaw`SELECT o.number,o.id AS "orderId",o."deliveredAt",i.quantity,i."linePriceMinor" FROM order_items i JOIN active_orders o ON o.id=i."orderId" JOIN outlet_menu_items om ON om.id=i."outletMenuItemId" WHERE ${done} AND om."menuItemId"=${parse(z.string().uuid(), q.product)} AND i.status NOT IN ('voided','cancelled','rejected','unavailable') ORDER BY o."deliveredAt" DESC,i.id ${limit}`,
      };
    case 'inventory': {
      const stocks =
        await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,b."locationKey" AS location,b."onHand",b.reserved,b."onHand"-b.reserved AS available,(b."onHand"::numeric*m."costPriceMinor")::float8 AS "valueMinor",v.used AS "soldUnits",CASE WHEN v.used>0 THEN round(greatest(0,b."onHand"-b.reserved)*${1 + (+dates.lte - +dates.gte) / 86400000}::numeric/v.used,1)::float8 END AS "estimatedDaysLeft" FROM stock_balances b JOIN menu_items m ON m.id=b."menuItemId" LEFT JOIN LATERAL (SELECT coalesce(-sum(s.quantity) FILTER(WHERE s.quantity<0 AND s.kind='fulfill'),0)::int AS used FROM stock_movements s WHERE s."balanceId"=b.id AND s."createdAt">=${w.start} AND s."createdAt"<${w.end}) v ON true WHERE b."propertyId"=${p} AND m."stockTracked" ORDER BY available,b.id`;
      const movements =
        await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,b."locationKey" AS location,s.kind,s.quantity,s.reason,s."createdAt",u.name AS staff FROM stock_movements s JOIN stock_balances b ON b.id=s."balanceId" JOIN menu_items m ON m.id=b."menuItemId" LEFT JOIN users u ON u.id=s."actorId" WHERE s."propertyId"=${p} AND s."createdAt">=${w.start} AND s."createdAt"<${w.end} ORDER BY s."createdAt" DESC,s.id ${limit}`;
      const losses =
        await db.$queryRaw`SELECT m."baseNameI18n"->>'en' AS product,b."locationKey" AS location,s.kind,s.reason,s.quantity,-s.quantity*m."costPriceMinor"::float8 AS "removedCostMinor",s."createdAt",u.name AS staff FROM stock_movements s JOIN stock_balances b ON b.id=s."balanceId" JOIN menu_items m ON m.id=b."menuItemId" LEFT JOIN users u ON u.id=s."actorId" WHERE s."propertyId"=${p} AND s.quantity<0 AND s.kind<>'fulfill' AND s."createdAt">=${w.start} AND s."createdAt"<${w.end} ORDER BY s."createdAt" DESC,s.id ${limit}`;
      return { stocks, movements, nonSaleRemovals: losses };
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

async function expenseRows(
  db: PrismaClient,
  p: string,
  currency: string,
  dates: { gte: Date; lte: Date },
  page: { skip: number; take: number },
  outletId?: string,
  categoryId?: string,
) {
  const records = await db.expense.findMany({
    where: { propertyId: p, currency, incurredOn: dates, outletId, categoryId, status: 'approved' },
    orderBy: [{ incurredOn: 'desc' }, { id: 'asc' }],
    ...page,
    select: {
      remarks: true,
      incurredOn: true,
      category: { select: { name: true } },
      supplier: { select: { name: true } },
      outletId: true,
      amountMinor: true,
      paymentMethod: true,
      createdBy: true,
      decidedBy: true,
      decidedAt: true,
      decisionReason: true,
      recurringExpenseId: true,
    },
  });
  const names = new Map(
    (
      await db.user.findMany({
        where: {
          id: {
            in: records.flatMap((r) => (r.decidedBy ? [r.createdBy, r.decidedBy] : [r.createdBy])),
          },
        },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  return records.map(
    ({
      category,
      supplier,
      outletId,
      createdBy,
      decidedBy,
      recurringExpenseId,
      incurredOn,
      ...rest
    }) => ({
      ...rest,
      day: incurredOn.toISOString().slice(0, 10),
      category: category.name,
      supplier: supplier?.name,
      outlet: outletId ?? 'Property',
      enteredBy: names.get(createdBy),
      approvedBy: decidedBy ? names.get(decidedBy) : null,
      recurring: !!recurringExpenseId,
    }),
  );
}
