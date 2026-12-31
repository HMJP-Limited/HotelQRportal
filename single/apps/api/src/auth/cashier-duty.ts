import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { activateTenantScope } from '../prisma/tenant-context.js';

type Db = Prisma.TransactionClient;
export function cashierProperties(actor: StaffUserData) {
  if (actor.roles.some((r) => r.role === 'group_admin')) return [];
  return [...new Set(actor.roles.filter((r) => r.role === 'cashier').map((r) => r.propertyId))];
}

export async function checkedIn(
  db: Db,
  propertyId: string,
  userId: string,
  shift: { origin: string; id: string },
) {
  return (
    shift.origin === 'staff_login' ||
    !!(await db.auditLog.findFirst({
      where: {
        propertyId,
        actorId: userId,
        targetType: 'staff_shift',
        targetId: shift.id,
        action: 'staff_shift.checked_in',
      },
      select: { id: true },
    }))
  );
}

// Require a persisted check-in, including on read-only and delegated requests.
// The date in an order or a queued command never authorizes the current session.
export async function requireCashierDuty(
  db: Db,
  actor: StaffUserData,
  endpoint: string,
  now = new Date(),
) {
  const hotels = cashierProperties(actor);
  if (
    !hotels.length ||
    /^\/api\/v1\/(?:auth\/(?:logout|session\/(?:clock|activity)|refresh|mobile\/refresh)|staff\/(?:my-page-access|mobile\/(?:profile|terminal)|outlets|properties\/[^/]+\/shift-duty(?:\/preview|\/start|\/[^/]+\/extensions)?))\/?$/.test(
      endpoint,
    )
  )
    return;
  const shifts = await db.staffShift.findMany({
    where: {
      propertyId: { in: hotels },
      userId: actor.id,
      startsAt: { lte: now },
      endsAt: { gt: now },
      status: 'scheduled',
    },
    select: { id: true, origin: true, propertyId: true, endsAt: true },
  });
  const active = new Set<string>();
  let expires = Infinity;
  for (const shift of shifts) {
    if (await checkedIn(db, shift.propertyId, actor.id, shift)) {
      active.add(shift.propertyId);
      expires = Math.min(expires, +shift.endsAt);
    }
  }
  if (!active.size)
    throw new ForbiddenException({
      error: {
        code: 'SHIFT_REQUIRED',
        message: 'Start your shift or request an extension before continuing.',
      },
    });
  if (active.size !== hotels.length || actor.roles.some((r) => !active.has(r.propertyId))) {
    actor.roles = actor.roles.filter((r) => active.has(r.propertyId));
    actor.grants = actor.grants?.filter((g) => active.has(g.propertyId));
    if (actor.propertyId && !active.has(actor.propertyId))
      actor.propertyId = actor.roles[0]!.propertyId;
    activateTenantScope(active);
  }
  return expires;
}
