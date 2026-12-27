import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { personalAccess } from './my-access.js';
import { assertGrantOwner } from './tasks.js';

export async function accessReview(
  tx: Prisma.TransactionClient,
  owner: StaffUserData,
  p: string,
  id: string,
) {
  await assertGrantOwner(tx, owner, p);
  const target = await tx.user.findUnique({
    where: { id },
    select: {
      name: true,
      status: true,
      lastAuthenticatedAt: true,
      jobTitle: true,
      roleAssignments: {
        where: { propertyId: p, OR: [{ scope: null }, { scope: { not: 'unassigned' } }] },
        select: { role: true, outletId: true, propertyId: true },
      },
    },
  });
  if (!target?.roleAssignments.length) throw new ForbiddenException();
  const roles = target.roleAssignments.map((r) => ({ ...r, outletId: r.outletId ?? undefined }));
  const mixed =
    roles.some((r) => r.role === 'director') && roles.some((r) => r.role !== 'director');
  const access =
    target.status !== 'active' || mixed
      ? null
      : (
          await personalAccess(tx, {
            id,
            name: target.name,
            propertyId: p,
            email: '',
            supervisor: /\bsupervisor\b/i.test(target.jobTitle ?? ''),
            roles,
          })
        ).properties[0];
  const history = await tx.auditLog.findMany({
    where: { propertyId: p, targetId: id, action: { startsWith: 'staff.' } },
    select: { action: true, createdAt: true, actorId: true },
    orderBy: { createdAt: 'desc' },
    take: 40,
  });
  const roster = await tx.$queryRaw<
    {
      day: string;
      scheduled: number;
      worked: number | null;
      leave: boolean;
      pending: boolean;
      shifts: number;
    }[]
  >`
 with shifts as (select (s."startsAt" at time zone 'UTC' at time zone h."timeZone")::date as work_day,
 sum(extract(epoch from s."endsAt"-s."startsAt")/60)::int scheduled,count(*)::int shifts
 from staff_shifts s join properties h on h.id=s."propertyId"
 where s."userId"=${id} and h.id=${p} and s.status='scheduled' and s."endsAt"<=now() at time zone 'UTC'
 and s."endsAt">=(now() at time zone 'UTC')-interval '30 days' group by 1),
 records as (select data,kind from hotel_controls where property_id=${p} and data->>'employee'=${id} and kind in ('Attendance','Leave'))
 select work_day::text as "day",scheduled,shifts,
 (select sum((data->>'workedMinutes')::integer)::int from records where kind='Attendance' and data->>'day'=work_day::text) worked,
 exists(select from records where kind='Leave' and work_day::text between data->>'start' and data->>'end') as leave,
 exists(select from hotel_requests where property_id=${p} and kind in ('Attendance','Leave') and state in ('Pending','Endorsed') and data->>'employee'=${id}
 and (data->>'day'=work_day::text or work_day::text between data->>'start' and data->>'end')) pending
 from shifts order by 1 desc`;
  const flags: string[] = [];
  if (mixed) flags.push('Resolve the mixed director and operational assignments.');
  if (target.status !== 'active') flags.push('Inactive account. No access preview available.');
  if (!target.lastAuthenticatedAt) flags.push('No sign-in recorded.');
  else if (Date.now() - target.lastAuthenticatedAt.getTime() > 30 * 86400000)
    flags.push('No sign-in in 30 days. Check whether access is still needed.');
  if (new Set(roles.map((r) => r.role)).size > 1)
    flags.push('Multiple duties. Check approval separation and outlet scope.');
  if (access?.entries.some((e) => e.additional))
    flags.push('Review additional grants against current duties.');
  return { access, history, roster, flags };
}
