import { ConflictException } from '@nestjs/common';
import { timedRooms } from '../foundation/availability.js';
import { permit, requireThat, type Tx } from '../foundation/model.js';
import { assertGrantOwner, myTasks } from '../staff/tasks.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export async function canDateStay(tx: Tx, user: StaffUserData, p: string) {
  if (user.lockedStation) return false;
  if (user.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'group_admin')) {
    await assertGrantOwner(tx, user, p);
    return true;
  }
  return (
    (await myTasks(tx, user)).some(
      (g) => g.propertyId === p && !g.outletId && g.tasks.includes('booking.departure'),
    ) &&
    !!(await tx.user.findFirst({ where: { id: user.id, status: 'active' }, select: { id: true } }))
  );
}
export async function expectedDeparture(tx: Tx, user: StaffUserData, p: string, value: string) {
  permit(await canDateStay(tx, user, p));
  // Browser datetime-local inputs belong to the hotel, even on a remote station.
  const [row] = await tx.$queryRaw<
    { at: Date }[]
  >`select case when ${value}::text ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
 then ${value}::timestamptz else ${value}::timestamp at time zone "timeZone" end as at from properties where id=${p}`;
  requireThat(
    row && row.at.getTime() > Date.now() && row.at.getTime() <= Date.now() + 365 * 86400000,
    'Choose an expected departure in the next 365 days.',
  );
  return row.at;
}
export async function guardDiary(
  tx: Tx,
  p: string,
  room: string,
  start: Date,
  end: Date | null,
  stay?: string,
) {
  if (
    (end && end <= start) ||
    !(await timedRooms(tx, p, room, start, end, stay ? 'extend' : 'admit', stay)).length
  )
    throw new ConflictException(
      'Review occupancy, reservations, release, turnover and maintenance before proceeding.',
    );
}
export async function saveWindow(tx: Tx, id: string, at: Date) {
  await tx.$executeRaw`insert into booking_stay_windows(stay,expected_at) values(${id},${at}) on conflict(stay) do update set expected_at=excluded.expected_at,revision=booking_stay_windows.revision+1`;
}
export async function requireInspection(tx: Tx, id: string) {
  await tx.$executeRaw`update hotel_room_work w set state='Rework',version=w.version+1,updated=now() where w.room=${id} and exists(select from booking_inventory where room=w.room)`;
}
