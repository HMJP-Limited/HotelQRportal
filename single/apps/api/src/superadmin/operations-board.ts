import { timedBill, ticketClock } from '../finance/bill-balance.js';
import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { OperationsBoard, OperationsQuery } from '@hotelqr/contracts';
import { ACTIVE } from './system-overview.js';

export interface BoardProperty {
  id: string;
  name: string;
  outlets: Array<{
    id: string;
    nameI18n: Prisma.JsonValue;
    type: string;
    status: string;
    isAcceptingOrders: boolean;
    pausedReason: string | null;
    leadTimeMinutes: number;
  }>;
}
function names(value: Prisma.JsonValue) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}
export function orderTiming(
  now: Date,
  placedAt: Date,
  releaseAt: Date | null,
  leadTimeMinutes: number,
) {
  const ageSeconds = Math.max(
    0,
    Math.floor((now.getTime() - (releaseAt ?? placedAt).getTime()) / 1000),
  );
  const targetSeconds = Math.max(60, leadTimeMinutes * 60);
  return {
    ageSeconds,
    targetSeconds,
    sla:
      releaseAt && releaseAt > now
        ? ('scheduled' as const)
        : ageSeconds >= targetSeconds
          ? ('breached' as const)
          : ageSeconds >= targetSeconds * 0.8
            ? ('at_risk' as const)
            : ('on_track' as const),
  };
}

export async function collectOperationsBoard(
  db: Prisma.TransactionClient,
  property: BoardProperty,
  query: OperationsQuery,
  now: Date,
): Promise<OperationsBoard> {
  if (query.outletId && !property.outlets.some((o) => o.id === query.outletId))
    throw new NotFoundException('Outlet not found in this property');
  const scope = { propertyId: property.id, isSynthetic: false, status: { in: ACTIVE } };
  const cutoff = new Date(now.getTime() - 86_400_000);
  const current: Prisma.OrderWhereInput = { ...scope, placedAt: { gte: cutoff, lte: now } };
  const older: Prisma.OrderWhereInput = { ...scope, placedAt: { lt: cutoff } };
  const risk = (factor: number): Prisma.OrderWhereInput => ({
    OR: property.outlets.map((o) => {
      const before = new Date(now.getTime() - Math.max(60, o.leadTimeMinutes * 60) * factor * 1000);
      return {
        outletId: o.id,
        OR: [{ releaseAt: { lte: before } }, { releaseAt: null, placedAt: { lte: before } }],
      };
    }),
  });
  const where: Prisma.OrderWhereInput = {
    ...scope,
    AND: [
      query.window === 'current'
        ? { placedAt: { gte: cutoff, lte: now } }
        : query.window === 'older'
          ? { placedAt: { lt: cutoff } }
          : { placedAt: { lte: now } },
      ...(query.outletId ? [{ outletId: query.outletId }] : []),
      ...(query.status !== 'all' ? [{ status: query.status }] : []),
      ...(query.risk !== 'all' ? [risk(query.risk === 'breached' ? 1 : 0.8)] : []),
      ...(query.search
        ? [
            {
              OR: [
                { number: { contains: query.search, mode: 'insensitive' as const } },
                { room: { number: { contains: query.search, mode: 'insensitive' as const } } },
                { table: { label: { contains: query.search, mode: 'insensitive' as const } } },
              ],
            },
          ]
        : []),
    ],
  };
  const [currentCounts, olderCounts, attention, breached, pendingApprovals, openRequests, total] =
    await Promise.all([
      db.order.groupBy({ by: ['outletId', 'status'], where: current, _count: { _all: true } }),
      db.order.groupBy({ by: ['outletId'], where: older, _count: { _all: true } }),
      db.order.count({ where: { AND: [current, risk(0.8)] } }),
      db.order.count({ where: { AND: [current, risk(1)] } }),
      db.managerActionRequest.count({ where: { propertyId: property.id, status: 'pending' } }),
      db.serviceRequest.count({
        where: { propertyId: property.id, status: { in: ['open', 'claimed'] } },
      }),
      db.order.count({ where }),
    ]);
  const pageSize = 20,
    pageCount = Math.max(1, Math.ceil(total / pageSize)),
    page = Math.min(query.page, pageCount);
  const rows = await db.order.findMany({
    where,
    orderBy: [
      { placedAt: query.sort === 'oldest' ? 'asc' : 'desc' },
      { id: query.sort === 'oldest' ? 'asc' : 'desc' },
    ],
    take: pageSize,
    skip: (page - 1) * pageSize,
    select: {
      id: true,
      number: true,
      outletId: true,
      status: true,
      ...timedBill,
      placedAt: true,
      releaseAt: true,
      scheduledFor: true,
      acceptedAt: true,
      readyAt: true,
      outAt: true,
      totalMinor: true,
      currency: true,
      paymentMethod: true,
      notes: true,
      room: { select: { number: true } },
      table: { select: { label: true } },
      outlet: { select: { id: true, nameI18n: true, leadTimeMinutes: true } },
      _count: { select: { items: true } },
      items: {
        orderBy: { id: 'asc' },
        take: 50,
        select: {
          id: true,
          quantity: true,
          status: true,
          unitPriceMinor: true,
          linePriceMinor: true,
          menuItemSnapshot: true,
        },
      },
    },
  });
  const count = (values: Array<{ _count: { _all: number } }>) =>
    values.reduce((n, r) => n + r._count._all, 0);
  return {
    generatedAt: now.toISOString(),
    propertyId: property.id,
    propertyName: property.name,
    summary: {
      current: count(currentCounts),
      older: count(olderCounts),
      ready: count(currentCounts.filter((r) => r.status === 'ready')),
      attention,
      breached,
      pendingApprovals,
      openRequests,
    },
    outlets: property.outlets.map((o) => ({
      id: o.id,
      nameI18n: names(o.nameI18n),
      type: o.type,
      status: o.status,
      accepting: o.status === 'active' && o.isAcceptingOrders,
      pausedReason: o.pausedReason,
      leadTimeMinutes: o.leadTimeMinutes,
      current: count(currentCounts.filter((r) => r.outletId === o.id)),
      older: count(olderCounts.filter((r) => r.outletId === o.id)),
    })),
    total,
    page,
    pageSize,
    pageCount,
    filters: { ...query, page },
    orders: rows.map(ticketClock).map(({ _count, ...o }) => ({
      ...o,
      paidAt: o.paidAt?.toISOString() ?? null,
      postedAt: o.postedAt?.toISOString() ?? null,
      placedAt: o.placedAt.toISOString(),
      scheduledFor: o.scheduledFor?.toISOString() ?? null,
      releaseAt: o.releaseAt?.toISOString() ?? null,
      acceptedAt: o.acceptedAt?.toISOString() ?? null,
      readyAt: o.readyAt?.toISOString() ?? null,
      outAt: o.outAt?.toISOString() ?? null,
      outlet: { ...o.outlet, nameI18n: names(o.outlet.nameI18n) },
      itemCount: _count.items,
      ...orderTiming(now, o.placedAt, o.releaseAt, o.outlet.leadTimeMinutes),
      items: o.items.map(({ menuItemSnapshot, ...item }) => {
        const snapshot =
          menuItemSnapshot &&
          typeof menuItemSnapshot === 'object' &&
          !Array.isArray(menuItemSnapshot)
            ? menuItemSnapshot
            : {};
        return {
          ...item,
          name: typeof snapshot.name === 'string' ? snapshot.name : 'Order item',
          notes: typeof snapshot.notes === 'string' ? snapshot.notes : null,
        };
      }),
    })),
  };
}
