import { executiveLinks, requestNotices } from './executive-display.js';
import { timedBill, orderClock } from '../finance/bill-balance.js';
import { creditWindow } from '../order/shift-credit.js';
import { financials, displayAmounts } from '../finance/order-financials.js';
import { mayInspectChanges, modifiedOrders, orderChanges } from './order-change-history.js';
import { lastStaffShift, orderShifts } from '../finance/order-shift.js';
import { discountLabelCredits, orderDiscountLabels } from './discount-labels.js';
import { outletMoveScope } from './outlet-transfer.js';
import { myTasks } from '../staff/tasks.js';
import { saleScope } from '../manager/settlement.js';
import { creditedOrders, firstOperator, transferable } from '../order/order-attribution.js';
import { chargeSummary } from '../order/charge-report.js';
import { orderSearch } from '../order/order-search.js';
import {
  billPayments,
  billPaymentState,
  dueOnBill,
  portionPaymentState,
} from '../finance/bill-balance.js';
import { Temporal } from '@js-temporal/polyfill';
import { BadRequestException } from '@nestjs/common';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaClient, Prisma } from '@prisma/client';
import { OrderStatusSchema, PaymentMethodSchema } from '@hotelqr/contracts';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { localToday, dateWindow } from '../reports/report-calendar.js';
import { assistedOutletScope } from './assisted-scope.js';

export const historyFilters = z
  .object({
    day: z
      .union([
        z.literal('today'),
        z.literal('all'),
        z.literal('shift'),
        z.literal('last_shift'),
        z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      ])
      .default('today'),
    through: z.iso.date().optional(),
    fromTime: z.iso.time({ precision: -1 }).optional(),
    untilTime: z.iso.time({ precision: -1 }).optional(),
    q: z.string().trim().max(80).optional(),
    outletId: z.string().uuid().optional(),
    status: OrderStatusSchema.optional(),
    paymentMethod: PaymentMethodSchema.or(z.literal('owner_internal')).optional(),
  })
  .strict();

export const historyQuery = historyFilters.extend({
  page: z.coerce.number().int().min(1).max(10000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
const newestOrders: Prisma.OrderOrderByWithRelationInput[] = [{ placedAt: 'desc' }, { id: 'desc' }];
type HistoryView = 'mine' | 'management' | 'till';

export async function personalOrders(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  query: z.infer<typeof historyQuery>,
  now = new Date(),
) {
  return readOrders(db, actor, propertyId, query, now, 'mine');
}

// Access is decided by the route. No client parameter can promote a personal query.
export function allOrders(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  query: z.infer<typeof historyQuery>,
  now = new Date(),
) {
  return readOrders(db, actor, propertyId, query, now, 'management');
}

export function tillOrders(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  query: z.infer<typeof historyQuery>,
  now = new Date(),
) {
  return readOrders(db, actor, propertyId, query, now, 'till');
}

export async function assistedOrderChanges(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  orderId: string,
  view: HistoryView,
  page: number,
) {
  if (actor.lockedStation) throw new ForbiddenException();
  const { where } = await resolveHistoryScope(
    db,
    actor,
    propertyId,
    { day: 'all' },
    new Date(),
    view,
  );
  const order = await db.order.findFirst({
    where: { AND: [where, { id: orderId }] },
    select: { id: true, propertyId: true, currency: true, outletId: true },
  });
  // A receiving outlet alone does not grant access to the full bill history.
  if (!order) throw new NotFoundException('Order history unavailable in this scope.');
  if (!mayInspectChanges(actor.roles, propertyId, order.outletId)) throw new ForbiddenException();
  return orderChanges(db, order, page);
}

async function resolveHistoryScope(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  propertyId: string,
  query: z.infer<typeof historyFilters>,
  now: Date,
  view: HistoryView,
  includeOrigin = false,
) {
  const managed = view === 'management';
  const till = view === 'till';
  if ((managed || till) && actor.lockedStation) throw new ForbiddenException();
  const managementRoles = managed
    ? actor.roles.filter(
        (role) =>
          role.propertyId === propertyId &&
          ['property_admin', 'manager', 'group_admin'].includes(role.role) &&
          (role.role !== 'group_admin' || !role.outletId),
      )
    : [];
  if (managed) {
    const transfer = await outletMoveScope(db, actor, propertyId);
    const readGrants = (await myTasks(db, actor)).filter(
      (grant) =>
        grant.propertyId === propertyId &&
        (grant.tasks.includes('orders.read') ||
          grant.tasks.includes('orders.move_shift') ||
          grant.tasks.includes('orders.reverse_request') ||
          grant.tasks.includes('orders.reverse_approve')),
    );
    if (transfer.all) managementRoles.push({ role: 'manager', propertyId });
    else
      for (const outletId of transfer.outlets)
        managementRoles.push({ role: 'manager', propertyId, outletId });
    for (const grant of readGrants)
      managementRoles.push({ role: 'manager', propertyId, outletId: grant.outletId ?? undefined });
  }
  const scope = assistedOutletScope(managed ? { ...actor, roles: managementRoles } : actor, till);
  if (!actor.id || !scope.OR?.some((o) => o.propertyId === propertyId))
    throw new ForbiddenException();
  const property = await db.property.findFirstOrThrow({
    where: { id: propertyId },
    select: { timeZone: true, name: true },
  });
  const timeZone = property.timeZone;
  const today = localToday(timeZone, now);
  const day = query.day === 'today' ? today : query.day;
  const byShift = day === 'shift' || day === 'last_shift';
  if ((query.fromTime || query.untilTime) && !query.through)
    throw new BadRequestException('Select both range dates.');
  if (byShift && (managed || query.through))
    throw new BadRequestException('Choose a valid order period.');
  if (
    (day === 'all' && query.through) ||
    (!byShift && day !== 'all' && (day > today || (query.through ?? day) > today))
  )
    throw new BadRequestException('Choose a date range ending today or earlier.');
  const period =
    day === 'all' || byShift ? null : dateWindow(day, query.through ?? day, timeZone, query);
  const outlets = (
    await db.outlet.findMany({
      where: { propertyId, ...scope },
      select: { id: true, nameI18n: true },
    })
  )
    .map((o) => ({
      id: o.id,
      name: String((o.nameI18n as Record<string, string>)?.en || 'Outlet'),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (query.outletId && !outlets.some((o) => o.id === query.outletId))
    throw new ForbiddenException();
  const sites = query.outletId ? [query.outletId] : outlets.map((o) => o.id);
  const previous =
    day === 'last_shift' ? await lastStaffShift(db, propertyId, actor.id, sites, now) : null;
  const shifts =
    day === 'last_shift'
      ? previous
        ? outlets
            .filter(
              (o) => sites.includes(o.id) && (!previous.outletId || o.id === previous.outletId),
            )
            .map((o) => ({
              outletId: o.id,
              outletName: o.name,
              kind: 'previous' as const,
              shiftId: previous.id,
              start: previous.startsAt,
              end: previous.endsAt,
            }))
        : []
      : byShift
        ? await orderShifts(db, actor, propertyId, sites, now)
        : undefined;
  const sales =
    view === 'mine'
      ? await saleScope(db, propertyId, sites, actor.id, period?.start, period?.end, shifts)
      : null;
  const moves = await db.$queryRaw<
    { id: string; outletId: string; name: string; matched: boolean; placedAt: Date }[]
  >`
    SELECT o.id, m.outlet_id AS "outletId", d."nameI18n"->>'en' AS name,
      m.outlet_id = ANY(${sites}::text[]) AS matched, coalesce(c.effective,o."placedAt") "placedAt"
    FROM paid_order_outlets m
    JOIN active_orders o ON o.id=m.order_id
    LEFT JOIN order_shift_credit c ON c.order_id=o.id
    JOIN outlets d ON d.id=m.outlet_id
    WHERE o."propertyId"=${propertyId} AND d."propertyId"=${propertyId}
      AND (m.outlet_id=ANY(${sites}::text[]) OR o."outletId"=ANY(${sites}::text[]))
      AND (${period?.start ?? null}::timestamp IS NULL OR coalesce(c.effective,o."placedAt")>=${period?.start ?? null})
      AND (${period?.end ?? null}::timestamp IS NULL OR coalesce(c.effective,o."placedAt")<${period?.end ?? null})
  `;
  const moved = new Map(moves.map((move) => [move.id, move]));
  const windows =
    shifts &&
    (await Promise.all(
      shifts.map(async (w) => ({
        outletId: w.outletId,
        AND: await creditWindow(db, propertyId, w.start, w.end, w.shiftId),
      })),
    ));
  const ordinary = sales
    ? sales.where(
        {
          ...myOrdersWhere(actor, propertyId, scope),
          outletId: query.outletId,
          ...(shifts && {
            AND: {
              OR: windows,
            },
          }),
        },
        includeOrigin,
      )
    : {
        propertyId,
        outlet: { propertyId, ...scope },
        outletId: query.outletId,
        isSynthetic: false,
      };
  const moveScope: Prisma.OrderWhereInput = {
    id: {
      in: moves
        .filter((move) =>
          shifts
            ? shifts.some(
                (w) =>
                  w.outletId === move.outletId && move.placedAt >= w.start && move.placedAt < w.end,
              )
            : move.matched || (view === 'mine' && !query.outletId),
        )
        .map((move) => move.id),
    },
    propertyId,
    isSynthetic: false,
    ...(view === 'mine' ? creditedOrders(actor.id) : {}),
  };
  const where: Prisma.OrderWhereInput = {
    ...(shifts?.length === 0 && { id: { in: [] } }),
    OR: [{ AND: [ordinary, { id: { notIn: [...moved.keys()] } }] }, moveScope],
    status: query.status,
    paymentMethod: query.paymentMethod,
    ...(period && { AND: await creditWindow(db, propertyId, period.start, period.end) }),
  };
  if (query.q) {
    const search = await orderSearch(
      db,
      query.q,
      query.outletId ? [query.outletId] : outlets.map((o) => o.id),
      where,
      sales ?? undefined,
      [...moved.keys()],
    );
    where.AND = [
      ...(where.AND ? [where.AND as Prisma.OrderWhereInput] : []),
      ...(Array.isArray(search) ? search : [search]),
    ];
  }
  return { property, timeZone, today, outlets, sales, moved, where, shifts, period, sites };
}

export async function ordersMatchingOutletFilters(
  tx: Prisma.TransactionClient,
  actor: StaffUserData,
  propertyId: string,
  filters: z.infer<typeof historyFilters>,
  view: HistoryView,
  source: string,
) {
  if (filters.outletId && filters.outletId !== source)
    throw new BadRequestException('The source outlet must match the current outlet filter.');
  const { where, sales, moved } = await resolveHistoryScope(
    tx,
    actor,
    propertyId,
    { ...filters, outletId: source },
    new Date(),
    view,
  );
  const orders = await tx.order.findMany({
    where,
    orderBy: newestOrders,
    select: {
      id: true,
      number: true,
      outletId: true,
      totalMinor: true,
      currency: true,
      room: { select: { number: true } },
      table: { select: { label: true } },
    },
  });
  return orders.flatMap((order) => {
    const move = moved.get(order.id);
    if ((move?.outletId ?? order.outletId) !== source || (!move && sales?.includes(order.id)))
      return [];
    return [
      {
        id: order.id,
        number: order.number,
        totalMinor: order.totalMinor,
        currency: order.currency,
        table: order.table?.label ?? null,
        room: order.room?.number ?? null,
      },
    ];
  });
}

async function readOrders(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  query: z.infer<typeof historyQuery>,
  now: Date,
  view: HistoryView,
) {
  const managed = view === 'management';
  const { property, timeZone, today, outlets, sales, moved, where, shifts, period, sites } =
    await resolveHistoryScope(db, actor, propertyId, query, now, view, true);
  const pageSize = query.pageSize ?? 20;
  const [total, rows] = await db.$transaction(
    [
      db.order.count({ where }),
      db.order.findMany({
        where,
        orderBy: newestOrders,
        skip: (query.page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          number: true,
          dailyNumber: true,
          financialRevision: true,
          diningCheckId: true,
          events: firstOperator,
          attribution: true,
          outletId: true,
          placedAt: true,
          status: true,
          paymentMethod: true,
          currency: true,
          subtotalMinor: true,
          serviceChargeMinor: true,
          taxMinor: true,
          tipMinor: true,
          totalMinor: true,
          ...timedBill,
          managerActions: discountLabelCredits,
          table: { select: { label: true } },
          room: { select: { number: true } },
          items: {
            select: {
              id: true,
              quantity: true,
              menuItemSnapshot: true,
              linePriceMinor: true,
              status: true,
            },
            orderBy: { id: 'asc' },
          },
        },
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const ids = rows.map((r) => r.id);
  const [figures, project, modified] = await Promise.all([
    financials(db, rows),
    sales?.history(ids),
    modifiedOrders(db, propertyId, ids),
  ]);
  const tags = ids.length
    ? await db.$queryRaw<{ id: string; breakfast: boolean; split: boolean }[]>`select o.id,
   exists(select 1 from breakfast_actions a where a."propertyId"=o."propertyId" and a."orderId"=o.id) as breakfast,
   exists(select 1 from prep_tickets t where t.order_id=o.id and t.destination<>o."outletId" and t.stage<>'cancelled') as split
   from active_orders o where o."propertyId"=${propertyId} and o.id=any(${ids}::text[])`
    : [];
  const staffIds = [
    ...new Set(
      rows
        .flatMap((r) => [r.attribution?.staffId, r.events?.[0]?.actorId])
        .filter((id): id is string => !!id),
    ),
  ];
  const names = new Map(
    staffIds.length
      ? (
          await db.user.findMany({
            where: {
              id: { in: staffIds },
              OR: [{ propertyId }, { roleAssignments: { some: { propertyId } } }],
            },
            select: { id: true, name: true },
          })
        ).map((u) => [u.id, u.name])
      : [],
  );
  const links = await executiveLinks(db, propertyId, ids);
  const purchases = new Map(
    (ids.length
      ? await db.$queryRaw<
          { id: string; state: string; name: string }[]
        >`select distinct on (a."targetId") a."targetId" id,a.action state,u.name from audit_logs a left join users u on u.id=a.after->>'login' where a."propertyId"=${propertyId} and a."targetType"='order' and a."targetId"=any(${ids}::text[]) and a.action in ('staff.purchase.assigned','staff.purchase.released','staff.purchase.deducted') order by a."targetId",a."createdAt" desc`
      : []
    ).map((r) => [r.id, r]),
  );
  const executiveRequests =
    view === 'mine' &&
    query.page === 1 &&
    !query.status &&
    (!query.paymentMethod || query.paymentMethod === 'owner_internal')
      ? await requestNotices(db, propertyId, sites, {
          creator: actor.id,
          search: query.q,
          windows: period
            ? sites.map((outletId) => ({ outletId, start: period.start, end: period.end }))
            : shifts,
        })
      : [];
  const byId = new Map(tags.map((t) => [t.id, t]));
  return {
    today,
    propertyName: property.name,
    timeZone,
    outlets,
    total,
    pageSize,
    shifts,
    executiveRequests,
    orders: rows.flatMap((row) => {
      const move = moved.get(row.id);
      const share = move ? undefined : project?.(row.id);
      if (sales?.includes(row.id) && !share && !move) return [];
      const {
        items,
        table,
        room,
        cashCollections: _cashCollections,
        cashPayouts: _cashPayouts,
        managerActions: _managerActions,
        pmsPostings: _pmsPostings,
        payments: _payments,
        attribution,
        events,
        ...order
      } = row;
      const dueMinor =
        row.paymentMethod === 'owner_internal' ? 0 : (share?.dueMinor ?? dueOnBill(row));
      const scopedItems = share
        ? items.filter((item) => share.lines.has(item.id))
        : items.filter((item) => item.status !== 'voided');
      return {
        staffName: share
          ? (names.get(actor.id) ?? null)
          : (names.get(attribution?.staffId ?? events?.[0]?.actorId ?? '') ?? null),
        originalName: managed && attribution ? names.get(events?.[0]?.actorId ?? '') : undefined,
        reassigned: !!attribution,
        assignmentVersion:
          !share && events?.[0]?.actorId && transferable(row.status)
            ? (attribution?.version ?? 0)
            : null,
        dueMinor,
        ...orderDiscountLabels({ ...row, items: scopedItems }, !!share),
        ...orderClock(row),
        ...links.get(row.id),
        ...(purchases.get(row.id)?.state === 'staff.purchase.assigned'
          ? { staffPurchase: 'Staff credit · ' + (purchases.get(row.id)?.name ?? 'Payroll') }
          : purchases.get(row.id)?.state === 'staff.purchase.deducted'
            ? { staffPurchase: 'Salary deducted' }
            : {}),
        paymentState: share?.voided
          ? null
          : share && billPaymentState(row) && row.paymentMethod !== 'owner_internal'
            ? portionPaymentState(share)
            : billPaymentState(row, dueMinor),
        ...order,
        ...(move && { registerOutletId: move.outletId, registerOutletName: move.name }),
        ...chargeSummary(row),
        ...(!share && displayAmounts(figures.get(row.id))),
        ...(share
          ? {
              portion: share.codes,
              originOnly: share.originOnly,
              bill: share.bill,
              ...(share.itemCredit > 0 && {
                originalTotalMinor: share.totalMinor,
                voidMinor: share.itemCredit,
              }),
              sourceOutlet: row.outletId,
              ...(share.voided && { status: 'voided' }),
              masterTotal: Math.max(
                0,
                row.totalMinor - _managerActions.reduce((n, a) => n + a.amountMinor, 0),
              ),
              totalMinor: share.totalMinor - share.itemCredit,
              subtotalMinor: share.subtotalMinor,
              serviceChargeMinor: share.serviceChargeMinor,
              tipMinor: share.tipMinor,
              taxMinor: share.taxMinor,
              outletId: share.originOnly ? row.outletId : share.outletId,
            }
          : {}),
        canViewChanges: mayInspectChanges(actor.roles, propertyId, row.outletId),
        modified: modified.has(row.id),
        breakfast: !!byId.get(row.id)?.breakfast,
        split: !!byId.get(row.id)?.split,
        table: table?.label ?? null,
        room: room?.number ?? null,
        items: scopedItems.map(({ id: _id, menuItemSnapshot, ...line }) => ({
          ...line,
          name: String((menuItemSnapshot as { name?: string } | null)?.name || 'Item').slice(
            0,
            160,
          ),
        })),
      };
    }),
  };
}

function myOrdersWhere(
  actor: StaffUserData,
  propertyId: string,
  scope: Prisma.OutletWhereInput,
): Prisma.OrderWhereInput {
  return {
    propertyId,
    outlet: { propertyId, ...scope },
    isSynthetic: false,
    // Later acceptance, collection or delivery does not make the actor the order taker.
    ...creditedOrders(actor.id),
  };
}
export const statsQuery = z
  .object({
    outletId: z.uuid().optional(),
    period: z.enum(['shift', 'last_shift', 'day', 'week', 'month', 'year']).default('day'),
    anchor: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();
type StatsQuery = z.infer<typeof statsQuery>;

export function calendarPeriod({ period, anchor }: StatsQuery, timeZone: string, today: string) {
  try {
    const date = Temporal.PlainDate.from(anchor ?? today);
    if (date.year < 1 || Temporal.PlainDate.compare(date, today) > 0) throw Error();
    const start =
      period === 'year'
        ? date.with({ month: 1, day: 1 })
        : period === 'month'
          ? date.with({ day: 1 })
          : period === 'week'
            ? date.subtract({ days: date.dayOfWeek % 7 })
            : date;
    const next = start.add({ [period + 's']: 1 });
    const range = dateWindow(start.toString(), next.subtract({ days: 1 }).toString(), timeZone);
    return {
      ...range,
      previous: start.subtract({ days: 1 }).toString(),
      next: next.toString() <= today ? next.toString() : null,
    };
  } catch {
    throw new BadRequestException('Select a valid calendar date up to today.');
  }
}

export async function personalStats(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  query: StatsQuery,
  now = new Date(),
) {
  const scope = assistedOutletScope(actor);
  const takesOrders = scope.OR?.some(
    (o) => o.propertyId === propertyId && (!query.outletId || !o.id || o.id === query.outletId),
  );
  const duties = actor.roles.filter(
    (r) =>
      r.propertyId === propertyId &&
      (!query.outletId || !r.outletId || r.outletId === query.outletId) &&
      ['runner', 'kitchen', 'bar'].includes(r.role),
  );
  if (!actor.id || (!takesOrders && !duties.length)) throw new ForbiddenException();
  const { timeZone, baseCurrency } = await db.property.findFirstOrThrow({
    where: { id: propertyId },
    select: { timeZone: true, baseCurrency: true },
  });
  const byShift = query.period === 'shift' || query.period === 'last_shift';
  const { start, end, ...range } = calendarPeriod(
    byShift ? { period: 'day' } : query,
    timeZone,
    localToday(timeZone, now),
  );
  const interval = { gte: start, lt: end };
  if (!takesOrders) {
    const shifts = byShift
      ? await orderShifts(
          db,
          actor,
          propertyId,
          (
            await db.outlet.findMany({
              where: {
                propertyId,
                id:
                  query.outletId ??
                  (duties.some((r) => !r.outletId)
                    ? undefined
                    : { in: duties.map((r) => r.outletId!) }),
              },
              select: { id: true },
            })
          ).map((o) => o.id),
          now,
          query.period === 'last_shift',
        )
      : undefined;
    const actions = await db.orderEvent.groupBy({
      by: ['toStatus'],
      where: {
        actorId: actor.id,
        ...(shifts?.length === 0 && { orderId: { in: [] } }),
        ...(shifts
          ? {
              AND: {
                OR: shifts.map((w) => ({
                  order: { outletId: w.outletId },
                  createdAt: { gte: w.start, lt: w.end },
                })),
              },
            }
          : { createdAt: interval }),
        OR: duties.map((r) => ({
          actorType: r.role === 'runner' ? 'runner' : 'kitchen',
          order: {
            propertyId,
            isSynthetic: false,
            outletId: query.outletId ?? r.outletId ?? undefined,
          },
        })),
      },
      _count: { _all: true },
    });
    return {
      ...range,
      timeZone,
      shifts,
      kind: 'service' as const,
      actions: Object.fromEntries(actions.map((a) => [a.toStatus, a._count._all])),
    };
  }
  const sites = query.outletId
    ? [query.outletId]
    : (await db.outlet.findMany({ where: { propertyId, ...scope }, select: { id: true } })).map(
        (o) => o.id,
      );
  const shiftScope = byShift
    ? await resolveHistoryScope(
        db,
        actor,
        propertyId,
        { day: query.period, outletId: query.outletId },
        now,
        'mine',
      )
    : undefined;
  const sales = shiftScope?.sales ?? (await saleScope(db, propertyId, sites, actor.id, start, end));
  const where = {
    paymentMethod: { not: 'owner_internal' as const },
    ...(shiftScope
      ? { AND: [shiftScope.where] }
      : {
          ...sales.where({ ...myOrdersWhere(actor, propertyId, scope), outletId: query.outletId }),
          AND: [await creditWindow(db, propertyId, start, end)],
        }),
  };
  let total = 0,
    fulfilled = 0,
    cancelled = 0,
    paid = 0,
    pending = 0,
    partial = 0,
    noCharge = 0;
  const amounts = new Map<string, { minor: number; sales: number; outstanding: number }>();
  // Payment state is independent of delivery and of who collected the money.
  // Bound the payments and credits loaded at once for long reporting periods.
  let after: string | undefined;
  for (;;) {
    const batch = await db.order.findMany({
      where: { ...where, ...(after ? { id: { gt: after } } : {}) },
      orderBy: { id: 'asc' },
      take: 500,
      select: { id: true, currency: true, status: true, totalMinor: true, ...billPayments },
    });
    const project = await sales.load(batch.map((o) => o.id));
    for (const row of batch) {
      const share = project(row.id);
      if (sales.includes(row.id) && (!share || share.voided)) continue;
      total++;
      if (['cancelled', 'voided', 'expired'].includes(row.status)) {
        cancelled++;
        continue;
      }
      const value = amounts.get(row.currency) ?? { minor: 0, sales: 0, outstanding: 0 };
      amounts.set(row.currency, value);
      const sale = share
        ? share.totalMinor - share.credit
        : Math.max(
            0,
            row.totalMinor - row.managerActions.reduce((sum, a) => sum + a.amountMinor, 0),
          );
      const due = share?.dueMinor ?? dueOnBill(row);
      value.sales += sale;
      value.outstanding += due;
      if (due > 0) {
        pending++;
        if (due < sale) partial++;
      } else if (sale === 0) noCharge++;
      else paid++;
      if (['delivered', 'completed', 'completed_with_comp'].includes(row.status)) {
        fulfilled++;
        value.minor += sale;
      }
    }
    if (batch.length < 500) break;
    after = batch[batch.length - 1]!.id;
  }
  if (!amounts.size) amounts.set(baseCurrency, { minor: 0, sales: 0, outstanding: 0 });
  return {
    ...range,
    timeZone,
    shifts: shiftScope?.shifts,
    kind: 'orders' as const,
    total,
    fulfilled,
    cancelled,
    paid,
    pending,
    partial,
    noCharge,
    values: Array.from(amounts, ([currency, value]) => ({ currency, ...value })),
  };
}
