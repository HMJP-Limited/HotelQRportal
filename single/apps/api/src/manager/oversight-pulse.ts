import { type Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { outletSelect, summary } from '../finance/pos-summary.js';

export async function pulse(
  tx: Prisma.TransactionClient,
  sites: Prisma.OutletGetPayload<{ select: typeof outletSelect }>[],
  start: Date,
  end: Date,
  hotel: boolean,
  operator?: string,
  grants?: string[],
) {
  const {
    propertyId: p,
    property: { timeZone: zone, baseCurrency: currency },
  } = sites[0]!;
  const ids = sites.map((s) => s.id);
  const now = new Date();
  const cutoff = new Date(Math.min(+now, +end));
  const previousStart = new Date(+start - (+end - +start));
  const previousEnd = new Date(+previousStart + Math.max(0, +cutoff - +start));
  const previous = await summary(tx, sites, {
    scope: 'hotel',
    operator,
    start: previousStart,
    end: previousEnd,
    timed: true,
  });
  const day = (at: Date) =>
    new Date(
      Temporal.Instant.fromEpochMilliseconds(+at).toZonedDateTimeISO(zone).toPlainDate().toString(),
    );
  const from = day(start),
    until = day(new Date(+end - 1));
  const context = hotel && !operator;
  const expenses =
    operator || (grants && !grants.includes('finance'))
      ? null
      : await tx.expense.aggregate({
          where: {
            propertyId: p,
            status: 'approved',
            currency,
            incurredOn: { gte: from, lte: until },
            ...(!hotel && { outletId: { in: ids } }),
          },
          _sum: { amountMinor: true },
          _count: true,
        });
  const duty = await tx.staffShift.findMany({
    where: {
      propertyId: p,
      userId: operator,
      ...(!hotel && { outletId: { in: ids } }),
      status: { not: 'cancelled' },
      startsAt: { lt: cutoff },
      endsAt: { gt: cutoff },
    },
    select: { startsAt: true, endsAt: true, role: true, user: { select: { name: true } } },
  });
  const kitchen = operator
    ? []
    : await tx.$queryRaw<
        { stage: string; count: number }[]
      >`select t.stage,count(*)::int as count from prep_tickets t join active_orders o on o.id=t.order_id where o."propertyId"=${p} and not o."isSynthetic" and t.destination=any(${ids}::text[]) and o."placedAt">=${start} and o."placedAt"<${end} group by t.stage`;
  const allowRooms = !grants || grants.includes('rooms');
  const rooms = context && allowRooms ? await tx.room.count({ where: { propertyId: p } }) : null;
  const occupied =
    context && allowRooms
      ? (
          await tx.roomStay.findMany({
            where: {
              room: { propertyId: p },
              checkedInAt: { lt: cutoff },
              OR: [{ checkedOutAt: null }, { checkedOutAt: { gte: cutoff } }],
            },
            select: { roomId: true },
            distinct: ['roomId'],
          })
        ).length
      : null;
  const breakfast =
    context && allowRooms
      ? await tx.$queryRaw<
          { day: string; rooms: number }[]
        >`select "serviceDate"::text as day,count(*)::int as rooms from breakfast_register where "propertyId"=${p} and "serviceDate" between ${from}::date and ${until}::date group by 1 order by 1 desc`
      : [];
  const current = context && +end > +now && +start <= +now;
  const terminals = current
    ? await tx.$queryRaw<
        { name: string; version: string; seenAt: Date | null; status: string }[]
      >`select coalesce(d.terminal->>'name',d.terminal->>'label',right(d.id,6)) as name,u.version,u."seenAt",u.status from staff_devices d left join pos_updates u on u."deviceId"=d.id where d."propertyId"=${p} and d.platform='windows' and d.status='approved'`
    : [];
  const stock =
    current && (!grants || grants.includes('inventory'))
      ? await tx.$queryRaw<
          { name: string; location: string; available: number; minimum: number; alerts: boolean }[]
        >`select coalesce(product,sku) as name,location,"onHand"-reserved available,minimum,alerts from operational_balances where "propertyId"=${p} and location is not null`
      : [];
  const snapshots = context
    ? await tx.auditLog.findMany({
        where: {
          propertyId: p,
          action: 'oversight.hotel_snapshot',
          createdAt: { gte: start, lt: end },
        },
        select: { after: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
    : [];
  return {
    grants,
    snapshots: snapshots.map((s) => s.after),
    context,
    current,
    cutoff,
    previous: previous.totals,
    previousStart,
    previousEnd,
    expenses: expenses ? (expenses._sum.amountMinor ?? 0) : null,
    rooms,
    occupied:
      occupied === 0 && !(await tx.roomStay.count({ where: { room: { propertyId: p } } }))
        ? null
        : occupied,
    breakfast,
    terminals,
    kitchen,
    duty,
    stock,
  };
}
