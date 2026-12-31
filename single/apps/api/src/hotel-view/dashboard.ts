import { lodgingReport } from '../foundation/lodging-reports.js';
import { context } from '../foundation/model.js';
import { rule } from '../foundation/registration-gate.js';
import { deliveredSales, financials, activeLine } from '../finance/order-financials.js';
import { Prisma, PrismaClient } from '@prisma/client';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Temporal } from '@js-temporal/polyfill';
import { dateWindow, localToday } from '../reports/report-calendar.js';
import { COMPLETED, ACTIVE } from '../superadmin/system-overview.js';
import { billDestination, billLocation, billPayments, dueOnBill } from '../finance/bill-balance.js';
import { check, parse, type Viewer } from './access.js';

// Read the same assignment as My Orders, with an original entry fallback for legacy rows.
// The outer orders table is aliased as o. Scalar subqueries preserve one row per order.
export const attributedStaff = Prisma.sql`COALESCE(
 (SELECT a."staffId" FROM order_attributions a WHERE a."orderId"=o.id AND a."propertyId"=o."propertyId"),
 (SELECT e."actorId" FROM order_events e WHERE e."orderId"=o.id AND e."actorType"='staff' AND e.revision=1 AND e."fromStatus" IS NULL ORDER BY e.id LIMIT 1),
 o."createdByStaff")`;

const query = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    outlet: z.string().uuid().optional(),
  })
  .strict();
const name = (n: Prisma.JsonValue) =>
  String(
    n && typeof n === 'object'
      ? ((n as Record<string, string>).en ?? Object.values(n)[0] ?? 'Outlet')
      : (n ?? 'Outlet'),
  );
const captureStates = [
  'captured',
  'refunded',
  'refund_pending',
  'refund_unknown',
  'refund_initiating',
  'partially_refunded',
];
export function dateRange(zone: string, from?: string, to?: string, now = new Date()) {
  const today = localToday(zone, now);
  const w = dateWindow(from ?? today, to ?? today, zone);
  if (w.to > today) throw new BadRequestException('Select a period through today.');
  const days = Temporal.PlainDate.from(w.from).until(Temporal.PlainDate.from(w.to)).days + 1;
  const priorStart = new Date(
    Temporal.PlainDate.from(w.from).subtract({ days }).toZonedDateTime(zone).epochMilliseconds,
  );
  const priorEnd =
    w.to === today
      ? new Date(
          Temporal.Instant.fromEpochMilliseconds(now.getTime())
            .toZonedDateTimeISO(zone)
            .subtract({ days }).epochMilliseconds,
        )
      : w.start;
  return { ...w, today, priorStart, priorEnd };
}
// Mirror billNetDue for all eligible bills without loading an entire hotel's ledger on a phone.
export function balances(scope: Prisma.Sql) {
  return Prisma.sql`SELECT o.id, o.number,o."outletId",o."placedAt",o."serviceChargeMinor",
 greatest(0,o."totalMinor"-coalesce((SELECT sum(m."amountMinor") FROM manager_action_requests m WHERE m."orderId"=o.id AND m.status='completed'),0))
 -coalesce((SELECT sum(c."amountMinor") FROM cash_collections c WHERE c."orderId"=o.id),0)
 +coalesce((SELECT sum(c."amountMinor") FROM cash_payouts c WHERE c."orderId"=o.id),0)
 -coalesce((SELECT sum(p."amountMinor"-coalesce(p."refundedAmountMinor",0)) FROM payments p WHERE p."orderId"=o.id AND p.status IN (${Prisma.join(captureStates)})),0)
 -coalesce((SELECT sum(p."amountMinor") FROM pms_postings p WHERE p."orderId"=o.id AND p.status='posted'),0) AS due
 FROM active_orders o WHERE ${scope} AND o.status IN (${Prisma.join([...ACTIVE, ...COMPLETED])})`;
}
export async function dashboard(db: PrismaClient, user: Viewer, p: string, input: unknown) {
  const opts = await check(db, user, p);
  const q = parse(query, input);
  const property = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: {
      timeZone: true,
      name: true,
      baseCurrency: true,
      outlets: {
        select: {
          id: true,
          nameI18n: true,
          isAcceptingOrders: true,
          pausedReason: true,
          status: true,
          leadTimeMinutes: true,
        },
      },
    },
  });
  const outlets = property.outlets.map((o) => ({
    id: o.id,
    name: name(o.nameI18n),
    open: o.isAcceptingOrders,
    reason: o.pausedReason,
    status: o.status,
    target: o.leadTimeMinutes,
  }));
  if (q.outlet && !outlets.some((o) => o.id === q.outlet)) throw new NotFoundException();
  const now = new Date(),
    currency = property.baseCurrency,
    zone = property.timeZone,
    w = dateRange(zone, q.from, q.to, now);
  const period = { gte: w.start, lt: w.end },
    dates = { gte: new Date(w.from), lte: new Date(w.to) };
  const scope = { propertyId: p, outletId: q.outlet },
    order = { ...scope, currency, paymentMethod: { not: 'owner_internal' }, isSynthetic: false };
  const sql = Prisma.sql`o."propertyId"=${p} AND NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal' AND o.currency=${currency} ${q.outlet ? Prisma.sql`AND o."outletId"=${q.outlet}` : Prisma.empty}`;
  const completeSql = Prisma.sql`${sql} AND o.status IN (${Prisma.join(COMPLETED)}) AND o."deliveredAt">=${w.start} AND o."deliveredAt"<${w.end}`;
  const stale = new Date(+now - opts.delay * 60000);
  return db.$transaction(
    async (tx) => {
      const sales = await deliveredSales(tx, [p], w.start, w.end, q.outlet, currency);
      const previous = (
        await deliveredSales(tx, [p], w.priorStart, w.priorEnd, q.outlet, currency)
      ).reduce((n, r) => n + r._sum.totalMinor, 0);
      const series = await tx.$queryRaw<
        { bucket: string; amount: number }[]
      >`SELECT to_char(o."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${zone},${w.from === w.to ? 'HH24' : 'YYYY-MM-DD'}) AS bucket,sum(o.net_total)::float8 AS amount FROM financial_orders o WHERE ${completeSql} GROUP BY 1 ORDER BY 1`;
      const live = await tx.order.groupBy({
        by: ['outletId', 'status'],
        where: { ...order, status: { in: ACTIVE } },
        _count: true,
      });
      const delayed = await tx.order.groupBy({
        by: ['outletId'],
        where: {
          ...order,
          status: { in: ACTIVE },
          OR: [{ releaseAt: null, placedAt: { lte: stale } }, { releaseAt: { lte: stale } }],
        },
        _count: true,
        _min: { placedAt: true },
      });
      const due = await tx.$queryRaw<
        { outletId: string; amount: number; count: number }[]
      >`SELECT "outletId",sum(due)::float8 AS amount,count(*)::int AS count FROM (${balances(sql)}) bills WHERE due>0 GROUP BY 1`;
      const payments = await tx.payment.groupBy({
        by: ['method'],
        where: { order, currency, status: { in: captureStates }, capturedAt: period },
        _count: true,
        _sum: { amountMinor: true, refundedAmountMinor: true },
      });
      const cash = await tx.cashCollection.aggregate({
        where: { order, collectedAt: period },
        _count: true,
        _sum: { amountMinor: true },
      });
      const paidOut =
        (
          await tx.cashPayout.aggregate({
            where: { order, createdAt: period },
            _sum: { amountMinor: true },
          })
        )._sum.amountMinor ?? 0;
      const expenses = await tx.expense.aggregate({
        where: { ...scope, currency, incurredOn: dates, status: 'approved' },
        _sum: { amountMinor: true },
      });
      const cancellations = await tx.order.aggregate({
        where: { ...order, cancelledAt: period },
        _count: true,
        _sum: { totalMinor: true },
      });
      const charges =
        await tx.$queryRaw`SELECT coalesce(rule->>'unit',case when o."serviceChargeIsFixed" then 'fixed' else 'standard' end) AS kind, coalesce(rule->>'waived','false') AS waived,count(*)::int AS count,sum(coalesce((rule->>'units')::int,0))::float8 AS units,sum(o.net_service)::float8 AS amount,sum(coalesce((rule->>'rateMinor')::numeric*(rule->>'units')::numeric,0))::float8 AS nominal FROM financial_orders o LEFT JOIN LATERAL (SELECT i."menuItemSnapshot"->'serviceCount' AS rule FROM order_items i WHERE i."orderId"=o.id AND i."menuItemSnapshot" ? 'serviceCount' LIMIT 1) x ON true WHERE ${completeSql} AND (o.net_service>0 OR rule->>'waived'='true') GROUP BY 1,2`;
      const products =
        await tx.$queryRaw`SELECT i."menuItemSnapshot"->>'name' AS name,sum(i.quantity)::float8 AS qty,sum(i."linePriceMinor")::float8 AS amount, sum(CASE WHEN i."menuItemSnapshot"->>'costCurrency'=o.currency AND i."menuItemSnapshot"->>'costPriceMinor' ~ '^[0-9]+$' THEN (i."menuItemSnapshot"->>'costPriceMinor')::numeric*i.quantity END)::float8 AS cost, count(*) FILTER(WHERE i."menuItemSnapshot"->>'costCurrency' IS DISTINCT FROM o.currency OR coalesce(i."menuItemSnapshot"->>'costPriceMinor','') !~ '^[0-9]+$')::int AS missing FROM order_items i JOIN active_orders o ON o.id=i."orderId" WHERE ${completeSql} AND i.status NOT IN ('voided','cancelled','rejected','unavailable') GROUP BY 1 ORDER BY 3 DESC`;
      const flags = await tx.order.count({
        where: { ...order, cancelledAt: period, totalMinor: { gte: opts.cancellation * 100 } },
      });
      const pending = await tx.payment.count({
        where: { order, status: { in: ['pending', 'initializing', 'authorised'] } },
      });
      const failed = await tx.payment.count({
        where: { order, status: 'failed', updatedAt: period },
      });
      const printFailures = await tx.printJob.count({
        where: { ...scope, status: 'failed', updatedAt: period },
      });
      const openServices = await tx.serviceRequest.count({
        where: { ...scope, status: { in: ['open', 'claimed'] } },
      });
      const stock = await tx.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM operational_balances b WHERE b."propertyId"=${p} AND b.alerts AND b."onHand"-b.reserved<=b.minimum`;
      const variance = await tx.businessDay.count({
        where: {
          ...scope,
          currency,
          businessDate: dates,
          varianceMinor: { lt: 0, lte: -opts.shortage * 100 },
        },
      });
      const approvals =
        (await tx.expense.count({ where: { ...scope, status: 'submitted' } })) +
        (await tx.managerActionRequest.count({
          where: { propertyId: p, status: 'pending', order },
        }));
      const changes = await tx.auditLog.count({
        where: {
          propertyId: p,
          createdAt: period,
          action: { in: ['order.unpaid_edited', 'order.service_charge_waived'] },
        },
      });
      const alerts = [] as {
        event: string;
        title: string;
        count: number;
        target: string;
        runId?: string;
        critical: boolean;
        read: boolean;
      }[];
      const add = (key: string, title: string, count: number, target: string, critical = false) => {
        if (count)
          alerts.push({
            event: [w.from, w.to, q.outlet ?? 'all', key, count].join('/'),
            title,
            count,
            target,
            critical,
            read: false,
          });
      };
      const [late] = await tx.$queryRaw<
        { n: number }[]
      >`select count(*)::int n from audit_logs a where a."propertyId"=${p} and a.action='owner.followup.assigned' and (a.after->>'dueAt')::timestamptz<now() and (${q.outlet ?? ''}='' or a.after->>'outlet'=${q.outlet ?? ''}) and not exists(select 1 from audit_logs c where c."propertyId"=${p} and c.action='owner.followup.completed' and c."targetId"=a."targetId")`;
      add('overdue', 'Overdue manager follow-ups', late?.n ?? 0, 'followups', true);
      if (opts.highBill)
        add(
          'highBill',
          'High-value orders',
          await tx.order.count({
            where: { ...order, placedAt: period, totalMinor: { gte: opts.highBill * 100 } },
          }),
          'largeBills',
          true,
        );
      add('variance', 'Cash shortages', variance, 'shifts', true);
      add('cancel', 'High-value cancellations', flags, 'cancelled', true);
      add('approval', 'Decisions pending', approvals, 'approvals');
      add(
        'delay',
        'Delayed orders',
        delayed.reduce((a, r) => a + r._count, 0),
        'delayed',
      );
      if (opts.alertPayments) {
        add('fail', 'Failed payments', failed, 'payments');
        add('pending', 'Pending payments', pending, 'payments');
      }
      if (opts.alertStock) add('stock', 'Low stock · property', stock[0].count, 'stock');
      if (opts.alertChanges) add('changes', 'Amendments and waivers · property', changes, 'audit');
      if (opts.exports) {
        const fresh = await tx.reportNotification.findMany({
          where: {
            propertyId: p,
            userId: user.id,
            readAt: null,
            run: { status: 'ready', expiresAt: { gt: now } },
          },
          orderBy: { createdAt: 'desc' },
          take: 51,
          select: { id: true, runId: true },
        });
        if (fresh.length)
          alerts.push({
            title: 'Reports ready',
            count: fresh.length,
            target: 'inbox',
            runId: fresh[0].runId,
            event: 'report/' + fresh[0].id,
            critical: false,
            read: false,
          });
      }
      add('printer', 'Failed prints', printFailures, 'printers');
      const reads = await tx.$queryRaw<
        { event: string }[]
      >`SELECT event FROM hotel_view_reads WHERE owner_id=${user.id} AND property_id=${p} AND seen>now()-interval '24 hours'`;
      for (const a of alerts) a.read = reads.some((r) => r.event === a.event);
      const sum = (key: 'totalMinor' | 'taxMinor' | 'serviceChargeMinor') =>
        sales.reduce((a, r) => a + (r._sum[key] ?? 0), 0);
      const methods = payments.map((r) => ({
        name: r.method,
        count: r._count,
        amount: r._sum.amountMinor ?? 0,
        refund: r._sum.refundedAmountMinor ?? 0,
      }));
      if (cash._count)
        methods.push({
          name: 'Cash collected',
          count: cash._count,
          amount: cash._sum.amountMinor ?? 0,
          refund: 0,
        });
      return {
        name: property.name,
        currency,
        zone,
        at: now,
        from: w.from,
        to: w.to,
        today: w.today,
        opts,
        previous,
        series,
        outletNames: outlets.map(({ id, name }) => ({ id, name })),
        charges,
        products,
        alerts,
        methods,
        openServices,
        pending,
        failed,
        printFailures,
        approvals,
        sales: sum('totalMinor'),
        vat: sum('taxMinor'),
        service: sum('serviceChargeMinor'),
        count: sales.reduce((a, r) => a + r._count._all, 0),
        outstanding: due.reduce((a, r) => a + r.amount, 0),
        collected: methods.reduce((a, r) => a + r.amount, 0),
        refund: methods.reduce((a, r) => a + r.refund, 0),
        paidOut,
        expenses: expenses._sum.amountMinor ?? 0,
        cancelled: cancellations._count,
        cancelValue: cancellations._sum.totalMinor ?? 0,
        outlets: outlets
          .filter((o) => !q.outlet || q.outlet === o.id)
          .map((o) => ({
            ...o,
            sales: sales.find((r) => r.outletId === o.id)?._sum.totalMinor ?? 0,
            due: due.find((r) => r.outletId === o.id)?.amount ?? 0,
            active: live.filter((r) => r.outletId === o.id).reduce((a, r) => a + r._count, 0),
            ready: live.find((r) => r.outletId === o.id && r.status === 'ready')?._count ?? 0,
            delayed: delayed.find((r) => r.outletId === o.id)?._count ?? 0,
          })),
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 15000 },
  );
}

type Row = {
  title: string;
  note?: string;
  amount?: number | null;
  id?: string;
  action?: string;
  order?: string;
  formats?: string[];
  revision?: number;
  stamp?: string;
};
export async function drill(
  db: PrismaClient,
  user: Viewer,
  p: string,
  key: string,
  input: unknown,
) {
  const opts = await check(db, user, p);
  const q = parse(
    query.extend({
      page: z.coerce.number().int().min(0).max(10000).default(0),
      id: z.string().uuid().optional(),
      search: z.string().trim().max(64).optional(),
    }),
    input,
  );
  const property = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: {
      baseCurrency: true,
      timeZone: true,
      outlets: { select: { id: true, nameI18n: true } },
    },
  });
  const titles = new Map(property.outlets.map((o) => [o.id, name(o.nameI18n)]));
  if (q.outlet && !titles.has(q.outlet)) throw new NotFoundException();
  const currency = property.baseCurrency,
    zone = property.timeZone,
    w = dateRange(zone, q.from, q.to);
  const page = { skip: q.page * 40, take: 40 },
    scope = { propertyId: p, outletId: q.outlet },
    period = { gte: w.start, lt: w.end },
    dates = { gte: new Date(w.from), lte: new Date(w.to) };
  const order = {
      ...scope,
      paymentMethod: { not: 'owner_internal' },
      isSynthetic: false,
      currency,
    },
    time = (d: Date) =>
      d.toLocaleString('en-GB', {
        timeZone: zone,
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
  const out = (id?: string | null) => (id ? (titles.get(id) ?? 'Outlet') : 'Property');
  const rows: Row[] = [];
  if (key === 'approvals' || key === 'expenses') {
    const review = key === 'approvals';
    const items = await db.expense.findMany({
      where: { ...scope, ...(review ? { status: 'submitted' } : { incurredOn: dates }), currency },
      include: { category: true, creator: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      ...page,
    });
    for (const r of items)
      rows.push({
        title: r.category.name + ' · ' + r.status,
        note: [r.creator.name, out(r.outletId), r.incurredOn.toISOString().slice(0, 10), r.remarks]
          .filter(Boolean)
          .join(' · '),
        amount: r.amountMinor,
        id: r.id,
        stamp: r.updatedAt.toISOString(),
        action: review && r.createdBy !== user.id ? 'expense' : undefined,
      });
    if (review)
      for (const r of await db.managerActionRequest.findMany({
        where: { propertyId: p, status: 'pending', order },
        include: { order: { select: { number: true, outletId: true } } },
        orderBy: { requestedAt: 'asc' },
        ...page,
      }))
        rows.push({
          title: r.action + ' · ' + r.order.number,
          note: out(r.order.outletId) + ' · ' + r.reason,
          amount: r.amountMinor,
          id: r.id,
          action: r.requestedBy === user.id ? undefined : 'request',
        });
  } else if (key === 'payments' || key === 'collections') {
    const captures = key === 'collections';
    for (const r of await db.payment.findMany({
      where: {
        order,
        currency,
        ...(captures
          ? { capturedAt: period, status: { in: captureStates } }
          : {
              OR: [
                { updatedAt: period },
                { status: { in: ['pending', 'authorised', 'initializing'] } },
              ],
            }),
      },
      include: { order: { select: { number: true, outletId: true } } },
      ...page,
      orderBy: { updatedAt: 'desc' },
    }))
      rows.push({
        title: r.order.number + ' · ' + r.method,
        note: out(r.order.outletId) + ' · ' + r.status + ' · ' + time(r.capturedAt ?? r.updatedAt),
        amount: r.amountMinor,
        order: r.orderId,
      });
    for (const c of await db.cashCollection.findMany({
      where: { order, collectedAt: period },
      include: { order: { select: { number: true, outletId: true } } },
      ...page,
      orderBy: { collectedAt: 'desc' },
    }))
      rows.push({
        title: c.order.number + ' · Cash',
        amount: c.amountMinor,
        note: out(c.order.outletId) + ' · ' + time(c.collectedAt),
        order: c.orderId,
      });
  } else if (key === 'shifts') {
    for (const r of await db.businessDay.findMany({
      where: { ...scope, currency, businessDate: dates },
      ...page,
      orderBy: { openedAt: 'desc' },
    }))
      rows.push({
        title: out(r.outletId) + ' · ' + r.status,
        note: r.businessDate.toISOString().slice(0, 10) + ' · Cash variance',
        amount: r.varianceMinor,
      });
  } else if (key === 'budgets') {
    for (const b of await db.budget.findMany({
      where: { ...scope, currency, periodStart: { lte: dates.lte }, periodEnd: { gte: dates.gte } },
      ...page,
      orderBy: { periodStart: 'desc' },
    })) {
      const spent = await db.expense.aggregate({
        where: {
          propertyId: p,
          currency,
          outletId: b.outletId ?? undefined,
          categoryId: b.categoryId ?? undefined,
          status: 'approved',
          incurredOn: { gte: b.periodStart, lte: b.periodEnd },
        },
        _sum: { amountMinor: true },
      });
      rows.push({
        title: b.name,
        note:
          out(b.outletId) +
          ' · ' +
          b.periodStart.toISOString().slice(0, 10) +
          ' to ' +
          b.periodEnd.toISOString().slice(0, 10) +
          ' · Remaining',
        amount: b.amountMinor - (spent._sum.amountMinor ?? 0),
      });
    }
  } else if (key === 'audit') {
    for (const r of await db.auditLog.findMany({
      where: {
        propertyId: p,
        createdAt: period,
        action: q.search ? { contains: q.search, mode: 'insensitive' } : undefined,
      },
      select: {
        action: true,
        actorId: true,
        actorType: true,
        reason: true,
        createdAt: true,
        targetId: true,
        targetType: true,
      },
      ...page,
      orderBy: { createdAt: 'desc' },
    }))
      rows.push({
        title: r.action,
        note: [time(r.createdAt), r.actorType, r.actorId?.slice(0, 8), r.reason]
          .filter(Boolean)
          .join(' · '),
        order:
          r.targetType === 'order' && z.string().uuid().safeParse(r.targetId).success
            ? (r.targetId ?? undefined)
            : undefined,
      });
  } else if (key === 'staff') {
    const people = await db.user.findMany({
      where: { isTestAccount: false, roleAssignments: { some: { propertyId: p } } },
      select: {
        id: true,
        name: true,
        status: true,
        lastAuthenticatedAt: true,
        roleAssignments: { select: { role: true, propertyId: true } },
        staffShifts: {
          where: {
            propertyId: p,
            startsAt: { lte: new Date() },
            endsAt: { gte: new Date() },
            status: { not: 'cancelled' },
          },
          select: { id: true },
        },
      },
      orderBy: { name: 'asc' },
      ...page,
    });
    const counts = await db.$queryRaw<{ staff: string; count: number }[]>`
      SELECT ${attributedStaff} AS staff, count(*)::int AS count FROM active_orders o
      WHERE o."propertyId"=${p} AND o.currency=${currency} AND NOT o."isSynthetic"
        AND o."paymentMethod"<>'owner_internal' AND o."placedAt">=${w.start} AND o."placedAt"<${w.end}
        ${q.outlet ? Prisma.sql`AND o."outletId"=${q.outlet}` : Prisma.empty}
      GROUP BY 1`;
    for (const r of people)
      rows.push({
        id: r.id,
        title: r.name + ' · ' + r.status,
        note: [
          ...new Set(r.roleAssignments.filter((a) => a.propertyId === p).map((a) => a.role)),
          (counts.find((c) => c.staff === r.id)?.count ?? 0) + ' assigned orders',
          r.staffShifts.length ? 'Scheduled now' : '',
          r.lastAuthenticatedAt ? 'Last login ' + time(r.lastAuthenticatedAt) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        action:
          r.id !== user.id &&
          r.roleAssignments.every((a) => a.role !== 'group_admin' && a.propertyId === p) &&
          ['active', 'suspended'].includes(r.status)
            ? r.status === 'active'
              ? 'suspend'
              : 'restore'
            : undefined,
      });
  } else if (key === 'rooms') {
    if (
      !q.outlet &&
      user.roles.some((r) => r.propertyId === p && r.role === 'group_admin' && !r.outletId)
    ) {
      const report = await db.$transaction(
        async (tx) => {
          const c = await context(tx, p, user);
          const settings = rule(c, 'reports');
          if (settings.enabled && settings.hotelView)
            return lodgingReport(
              c,
              { mode: 'management', from: w.from, to: w.to, download: false },
              true,
            );
        },
        { isolationLevel: 'RepeatableRead', timeout: 20000 },
      );
      if (report)
        rows.push(
          { title: report.title, note: 'Posted service nights · masked' },
          ...report.summary,
          ...report.sections.flatMap((s) =>
            s.rows.map((x) => ({ title: s.title + ' · ' + x.title, note: x.note })),
          ),
        );
    }

    const morning = await db.$queryRaw<
      {
        id: string;
        number: string;
        entries: { status: string; mode?: string; orderId?: string; pending?: boolean }[] | null;
      }[]
    >`SELECT r.id,r.number,b.entries FROM rooms r LEFT JOIN breakfast_register b ON b."roomId"=r.id AND b."propertyId"=r."propertyId" AND b."serviceDate"=${w.to}::date WHERE r."propertyId"=${p} ORDER BY r.number`;
    rows.push({
      title: 'Breakfast · ' + w.to,
      note:
        morning.filter((r) => r.entries?.length).length +
        ' occupied · ' +
        morning.filter((r) => r.entries?.length === 0).length +
        ' vacant · ' +
        morning.filter((r) => !r.entries).length +
        ' unconfirmed · ' +
        morning.flatMap((r) => r.entries ?? []).filter((e) => e.status === 'served').length +
        ' served',
    });
    for (const m of morning) {
      rows.push({
        title: 'Room ' + m.number,
        note:
          m.entries === null
            ? 'Unconfirmed'
            : m.entries.length
              ? m.entries
                  .map((e) =>
                    [e.pending ? 'Awaiting approval' : e.status, e.mode].filter(Boolean).join(' '),
                  )
                  .join(' · ')
              : 'Vacant',
      });
      for (const id of new Set(m.entries?.map((e) => e.orderId).filter(Boolean)))
        if (id) rows.push({ title: 'Delivery bill · Room ' + m.number, order: id });
    }
  } else if (key === 'services') {
    for (const r of await db.serviceRequest.findMany({
      where: { ...scope, OR: [{ createdAt: period }, { status: { in: ['open', 'claimed'] } }] },
      orderBy: { createdAt: 'desc' },
      ...page,
    }))
      rows.push({
        title: r.type + ' × ' + r.quantity,
        note: [r.status, r.locationLabel, out(r.outletId), time(r.createdAt)].join(' · '),
      });
  } else if (key === 'stock') {
    const low = await db.$queryRaw<
      { name: string; location: string; qty: number }[]
    >`SELECT i."baseNameI18n"->>'en' AS name,b."locationKey" AS location,b."onHand"-b.reserved AS qty FROM operational_balances b JOIN menu_items i ON i.id=b."menuItemId" WHERE b."propertyId"=${p} ORDER BY 3,i.id LIMIT 40 OFFSET ${page.skip}`;
    for (const r of low)
      rows.push({
        title: r.name || 'Tracked product',
        note: r.qty + ' available · ' + (r.qty <= opts.stock ? 'Low stock · ' : '') + r.location,
      });
  } else if (key === 'printers') {
    for (const r of await db.printJob.findMany({
      where: { ...scope, updatedAt: period },
      select: { status: true, attempts: true, updatedAt: true, provider: true },
      orderBy: { updatedAt: 'desc' },
      ...page,
    }))
      rows.push({
        title: r.provider + ' · ' + r.status,
        note: r.attempts + ' attempts · ' + time(r.updatedAt),
      });
  } else if (key === 'reports') {
    for (const r of await db.reportRun.findMany({
      where: { propertyId: p },
      ...page,
      orderBy: { createdAt: 'desc' },
      select: {
        title: true,
        id: true,
        formats: true,
        localFrom: true,
        localTo: true,
        status: true,
        expiresAt: true,
      },
    }))
      rows.push({
        title: r.title,
        note: r.localFrom + ' – ' + r.localTo + ' · ' + r.status,
        id: r.id,
        formats: r.status === 'ready' && r.expiresAt > new Date() && opts.exports ? r.formats : [],
      });
  } else if (key === 'schedules') {
    for (const r of await db.reportSchedule.findMany({
      where: { propertyId: p, ownerId: user.id },
      ...page,
      orderBy: { createdAt: 'desc' },
    }))
      rows.push({
        title: r.title,
        note: [r.frequency, r.localTime, r.timeZone, r.status].join(' · '),
        action: r.status === 'active' ? 'pauseSchedule' : undefined,
        id: r.id,
        revision: r.revision,
      });
  } else if (
    ['orders', 'sales', 'outstanding', 'live', 'delayed', 'cancelled', 'charges', 'bill'].includes(
      key,
    )
  ) {
    const cutoff = new Date(Date.now() - opts.delay * 60000);
    const where: Prisma.OrderWhereInput = {
      ...order,
      number: q.search ? { contains: q.search, mode: 'insensitive' } : undefined,
    };
    if (key === 'bill') where.id = parse(z.string().uuid(), q.id);
    else if (key === 'outstanding') {
      const sql = Prisma.sql`o."propertyId"=${p} AND NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal' AND o.currency=${currency} ${q.outlet ? Prisma.sql`AND o."outletId"=${q.outlet}` : Prisma.empty}`;
      const ids = await db.$queryRaw<
        { id: string }[]
      >`SELECT id FROM (${balances(sql)}) bills WHERE due>0 ORDER BY "placedAt" DESC,id LIMIT 40 OFFSET ${page.skip}`;
      where.id = { in: ids.map((r) => r.id) };
      page.skip = 0;
    } else if (key === 'sales' || key === 'charges') {
      where.status = { in: COMPLETED };
      where.deliveredAt = period;
      if (key === 'charges') where.serviceChargeMinor = { gt: 0 };
    } else if (key === 'cancelled') where.cancelledAt = period;
    else if (key === 'live' || key === 'delayed') {
      where.status = { in: ACTIVE };
      if (key === 'delayed')
        where.OR = [{ releaseAt: null, placedAt: { lte: cutoff } }, { releaseAt: { lte: cutoff } }];
    } else where.placedAt = period;
    const bills = await db.order.findMany({
      where,
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      ...page,
      include: { ...billLocation, ...billPayments, items: true },
    });
    const figures = await financials(db, bills);
    for (const b of bills) {
      const f = figures.get(b.id);
      const due = dueOnBill(b);
      rows.push({
        title: b.number + ' · ' + billDestination(b),
        note: [out(b.outletId), b.status, time(b.placedAt), b.cancelReason]
          .filter(Boolean)
          .join(' · '),
        amount:
          key === 'outstanding'
            ? due
            : key === 'charges'
              ? (f?.serviceChargeMinor ?? b.serviceChargeMinor)
              : (f?.netTotalMinor ?? b.totalMinor),
        order: key === 'bill' ? undefined : b.id,
      });
      if (key === 'bill') {
        for (const i of b.items.filter(activeLine))
          rows.push({
            title:
              i.quantity +
              ' × ' +
              String((i.menuItemSnapshot as { name?: string }).name ?? 'Product'),
            note: i.status,
            amount: i.linePriceMinor,
          });
        const c = (
          b.items.find(activeLine)?.menuItemSnapshot as
            { serviceCount?: { units: number; unit: string; waived: boolean } } | undefined
        )?.serviceCount;
        rows.push(
          { title: 'VAT included', amount: f?.taxMinor ?? b.taxMinor },
          {
            title: 'Service charge',
            note: c ? (c.waived ? 'Waived' : c.units + ' × ' + c.unit) : '',
            amount: f?.serviceChargeMinor ?? b.serviceChargeMinor,
          },
          { title: 'Outstanding', amount: due },
        );
        for (const log of await db.auditLog.findMany({
          where: { propertyId: p, targetType: 'order', targetId: b.id },
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: { reason: true, action: true, createdAt: true },
        }))
          rows.push({
            title: log.action,
            note: [time(log.createdAt), log.reason].filter(Boolean).join(' · '),
          });
      }
    }
  } else throw new NotFoundException();
  return {
    rows,
    more: rows.length >= 40 && !['rooms', 'bill'].includes(key),
    currency,
    controls: opts.controls,
  };
}
