import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { managementOnly } from '@hotelqr/contracts';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

import { capabilities, exceptions, getPolicy } from './breakfast-policy.js';
import { localToday } from '../reports/report-calendar.js';
export { capabilities, exceptions };
export const permissionEdit = z
  .object({
    revision: z.int().nonnegative(),
    assignments: z.array(z.string().uuid()).min(1),
    overrides: exceptions,
  })
  .strict();
type Overrides = z.infer<typeof exceptions>;
export type Rights = Record<(typeof capabilities)[number], boolean>;
export function breakfastLead(manages: boolean, rights: Rights, supervises: boolean) {
  return (
    manages ||
    supervises ||
    (rights.correct && rights.approve && rights.requests && rights.occupancy)
  );
}
type Grant = { role: string; propertyId: string; outletId?: string | null };
export async function breakfastAccess(
  db: Prisma.TransactionClient,
  propertyId: string,
  userId: string,
  roles: Grant[],
) {
  const grants = roles.filter((r) => r.propertyId === propertyId);
  if (!grants.length) throw new ForbiddenException('A staff role at this hotel is required.');
  const outlets = await db.outlet.findMany({
    where: { propertyId, status: 'active', type: { in: ['restaurant', 'in_room_dining'] } },
    select: { id: true, type: true, isAcceptingOrders: true },
  });
  const { settings, revision: policyRevision } = await getPolicy(db, propertyId);
  const eligible = outlets.filter(
    (o) => o.type === 'in_room_dining' || !settings.outlet || o.id === settings.outlet,
  );
  const rooms = outlets.filter((o) => o.type === 'in_room_dining');
  const roomOutlet = rooms.length === 1 ? rooms[0] : undefined;
  let limit = 0;
  if (settings.delegates.length) {
    const { timeZone } = await db.property.findUniqueOrThrow({
      where: { id: propertyId },
      select: { timeZone: true },
    });
    const day = localToday(timeZone);
    const ids = await db.roleAssignment.findMany({
      where: { propertyId, userId, id: { in: settings.delegates.map((d) => d.assignment) } },
      select: { id: true, outletId: true },
    });
    for (const d of settings.delegates)
      if (
        d.start <= day &&
        d.end >= day &&
        ids.some(
          (a) =>
            a.id === d.assignment &&
            (!a.outletId || eligible.some((o) => o.type === 'restaurant' && o.id === a.outletId)),
        )
      )
        limit = Math.max(limit, d.limit);
  }
  const [saved] = await db.$queryRaw<
    { revision: number; overrides: Overrides }[]
  >`SELECT revision,overrides FROM breakfast_permissions WHERE "propertyId"=${propertyId} AND "userId"=${userId}`;
  const [person] = await db.$queryRaw<
    { title: string | null }[]
  >`select "jobTitle" title from users where id=${userId}`;
  const { superAdmin, approveLimit, constraints, rights, defaults, overrides } =
    breakfastRoleRights(
      settings,
      grants,
      eligible,
      roomOutlet,
      saved?.overrides,
      limit,
      /\bsupervisor\b/i.test(person?.title ?? ''),
    );
  return {
    settings,
    managesBreakfast: grants.some(
      (g) =>
        (g.role === 'manager' && (!g.outletId || eligible.some((o) => o.id === g.outletId))) ||
        (!g.outletId && ['accountant', 'property_admin', 'group_admin'].includes(g.role)),
    ),
    superAdmin,
    policyRevision,
    approveLimit,
    constraints: [...new Set(constraints)],
    rights,
    defaults,
    overrides,
    revision: saved?.revision ?? 0,
    roomOutlet,
  };
}

/** Used for both the live register and the owner’s group preview.
 * A group preview has one property-wide role, no personal exceptions and no delegated limit. */
export function breakfastRoleRights(
  settings: Awaited<ReturnType<typeof getPolicy>>['settings'],
  grants: Grant[],
  eligible: { id: string }[],
  roomOutlet?: { id: string },
  savedOverrides: Overrides = {},
  limit = 0,
  supervisorTitle = false,
) {
  const has = (...names: string[]) =>
    grants.some(
      (r) => names.includes(r.role) && (!r.outletId || eligible.some((o) => o.id === r.outletId)),
    );
  const coversRooms = (...names: string[]) =>
    grants.some((r) => names.includes(r.role) && (!r.outletId || r.outletId === roomOutlet?.id));
  const supervisor = grants.some(
    (r) =>
      !r.outletId && ['accountant', 'manager', 'property_admin', 'group_admin'].includes(r.role),
  );
  const reception = supervisor || has('front_desk') || coversRooms('cashier');
  const service = reception || has('waiter', 'runner', 'cashier', 'manager');
  const kitchen = service || has('kitchen');
  const defaults: Rights = {
    view: kitchen,
    occupancy: reception,
    guests: reception,
    approve: supervisor,
    requests: service,
    prepare: kitchen,
    delivery:
      service &&
      coversRooms(
        'front_desk',
        'waiter',
        'runner',
        'accountant',
        'cashier',
        'manager',
        'property_admin',
        'group_admin',
      ),
    payment: supervisor || coversRooms('cashier'),
    correct: supervisor,
    reports: kitchen,
    identity: service,
    financial: supervisor || coversRooms('cashier'),
    close: supervisor,
    audit: supervisor,
    afterHours: false,
  };
  // Read-only service records take precedence over grants, overrides and mixed roles.
  if (managementOnly({ roles: grants, supervisor: supervisorTitle }, grants[0]?.propertyId ?? '')) {
    for (const k of capabilities) defaults[k] = false;
    if (
      grants.some(
        (g) =>
          ['manager', 'accountant', 'group_admin', 'property_admin', 'director'].includes(g.role) &&
          !g.outletId,
      ) ||
      coversRooms('manager', 'accountant')
    )
      Object.assign(defaults, {
        view: true,
        identity: true,
        financial: true,
        reports: true,
        audit: true,
      });
    return {
      superAdmin: false,
      approveLimit: 0,
      constraints: capabilities.filter((k) => !defaults[k]),
      rights: { ...defaults },
      defaults,
      overrides: {} as Overrides,
    };
  }
  const roleRules = grants
    .filter((g) => !g.outletId || eligible.some((o) => o.id === g.outletId))
    .flatMap((g) =>
      Object.entries(settings.roles)
        .filter(([r]) => r === g.role && !(supervisor && r === 'manager'))
        .map(([, rules]) => rules),
    );
  for (const key of capabilities) {
    if (roleRules.some((r) => r[key] === false)) defaults[key] = false;
    else if (roleRules.some((r) => r[key])) defaults[key] = true;
  }
  const superAdmin = grants.some((r) => r.role === 'group_admin' && !r.outletId);
  const overrides = exceptions.parse(superAdmin ? {} : savedOverrides);
  if (superAdmin) for (const k of capabilities) defaults[k] = true;
  const approveLimit = defaults.approve || overrides.approve ? 11 : limit;
  if (limit) defaults.approve = true;
  const constraints = superAdmin
    ? []
    : settings.blocked.filter(
        (k) => !(settings.exceptionsAllowed.includes(k) && overrides[k] === true),
      );
  if (!superAdmin) {
    if (!settings.delivery) constraints.push('delivery');
    if (settings.extras === 'blocked') constraints.push('guests', 'approve');
    if (settings.corrections === 'blocked') constraints.push('correct');
  }
  const rights = { ...defaults, ...overrides };
  rights.view =
    overrides.view ?? (defaults.view || limit > 0 || Object.values(overrides).includes(true));
  for (const key of constraints) rights[key] = false;
  if (!rights.view) for (const key of capabilities) rights[key] = false;
  return { superAdmin, approveLimit, constraints, rights, defaults, overrides };
}

export function breakfastTask(
  actor: StaffUserData,
  p: string,
  task: 'breakfast.record' | 'breakfast.supervise',
) {
  return !!actor.grants?.some((g) => g.propertyId === p && !g.outletId && g.tasks.includes(task));
}
export async function registerAccess(
  db: Prisma.TransactionClient,
  p: string,
  actor: StaffUserData,
) {
  if (actor.lockedStation) throw new ForbiddenException();
  const { rights, roomOutlet, settings, approveLimit, policyRevision, managesBreakfast } =
    await breakfastAccess(db, p, actor.id, actor.roles);
  const observer = managementOnly(actor, p);
  const delegated = !observer && breakfastTask(actor, p, 'breakfast.record');
  const lead =
    !observer &&
    breakfastLead(managesBreakfast, rights, breakfastTask(actor, p, 'breakfast.supervise'));
  const dated = lead || delegated;
  if (dated) rights.view = true;
  if (!observer && (managesBreakfast || breakfastTask(actor, p, 'breakfast.supervise'))) {
    Object.assign(rights, { reports: true, audit: true, financial: true });
  }
  if (observer)
    for (const key of Object.keys(rights) as (keyof typeof rights)[])
      if (!['view', 'reports', 'identity', 'financial', 'audit'].includes(key)) rights[key] = false;
  if (!rights.view) throw new ForbiddenException('Breakfast access required.');
  return { rights, roomOutlet, settings, approveLimit, policyRevision, lead, dated };
}
