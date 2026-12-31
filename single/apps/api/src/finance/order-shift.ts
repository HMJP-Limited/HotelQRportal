import { type Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { staffSchedule } from '../manager/shift-plan.controller.js';
import { dateWindow } from '../reports/report-calendar.js';

export function lastStaffShift(
  db: Prisma.TransactionClient,
  propertyId: string,
  userId: string,
  sites: string[],
  now = new Date(),
) {
  return db.staffShift.findFirst({
    where: {
      propertyId,
      userId,
      status: { not: 'cancelled' },
      endsAt: { lte: now },
      OR: [{ outletId: null }, { outletId: { in: sites } }],
    },
    orderBy: [{ endsAt: 'desc' }, { id: 'desc' }],
    select: { id: true, userId: true, outletId: true, startsAt: true, endsAt: true },
  });
}

export async function orderShifts(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  propertyId: string,
  outletIds: string[],
  now = new Date(),
  last = false,
) {
  if (last) {
    const previous = await lastStaffShift(db, propertyId, actor.id, outletIds, now);
    if (!previous) return [];
    const outlets = await db.outlet.findMany({
      where: { propertyId, id: { in: outletIds } },
      select: { id: true, nameI18n: true },
    });
    return outletIds
      .filter((id) => !previous.outletId || id === previous.outletId)
      .map((outletId) => ({
        outletId,
        outletName: String(
          (outlets.find((o) => o.id === outletId)?.nameI18n as Record<string, string>)?.en ||
            'Outlet',
        ),
        shiftId: previous.id,
        kind: 'previous' as const,
        start: previous.startsAt,
        end: previous.endsAt,
      }));
  }
  const { today, zone, outlets } = await staffSchedule(db, propertyId, actor, now);
  return outletIds.map((outletId) => {
    const outlet = outlets.find((site) => site.id === outletId);
    const worked = outlet?.periods.filter(
      (period) => period.source === 'Staff check-in' || period.source === 'Manager roster',
    );
    const recorded = worked?.filter((period) => period.start <= +now).at(-1);
    const active =
      recorded && recorded.end > +now
        ? recorded
        : recorded && recorded.end >= +now - 86400000
          ? null
          : outlet?.current;
    const shift = active ?? recorded ?? outlet?.previous;
    const range = shift
      ? { start: new Date(shift.start), end: new Date(shift.end) }
      : dateWindow(today, today, zone);
    return {
      outletId,
      ...(shift?.shiftId && { shiftId: shift.shiftId }),
      outletName: outlet?.name ?? 'Outlet',
      kind: active ? ('current' as const) : shift ? ('previous' as const) : ('today' as const),
      ...range,
    };
  });
}

export async function tillOrderWindow(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  propertyId: string,
  outletId: string,
  period: string | undefined,
) {
  if (period === 'last_shift') {
    const last = await lastStaffShift(db, propertyId, actor.id, [outletId]);
    return last ? { start: last.startsAt, end: last.endsAt, shiftId: last.id } : null;
  }
  if (period !== 'shift') return undefined;
  return (await orderShifts(db, actor, propertyId, [outletId]))[0];
}
