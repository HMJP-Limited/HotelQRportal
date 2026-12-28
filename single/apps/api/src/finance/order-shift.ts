import { type Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { staffSchedule } from '../manager/shift-plan.controller.js';
import { dateWindow } from '../reports/report-calendar.js';

export async function orderShifts(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  propertyId: string,
  outletIds: string[],
  now = new Date(),
) {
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
  if (period !== 'shift') return undefined;
  return (await orderShifts(db, actor, propertyId, [outletId]))[0];
}
