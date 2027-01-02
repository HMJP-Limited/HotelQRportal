import { permits, type Settings } from '../manager/oversight-access.js';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const operatingRoles = [
  'security',
  'stock_keeper',
  'waiter',
  'bar',
  'cashier',
  'front_desk',
  'kitchen',
  'runner',
];
export const gmStaffRoles = [...operatingRoles, 'supervisor'];
export function limitedManager(actor: StaffUserData, propertyId: string) {
  const local = actor.roles.filter((r) => r.propertyId === propertyId);
  return (
    local.some((r) => r.role === 'hotel_manager') &&
    !local.some((r) => !r.outletId && ['group_admin', 'property_admin'].includes(r.role))
  );
}
const managementRoles = ['group_admin', 'property_admin', 'manager'];

export function teamAccess(
  roles: StaffUserData['roles'],
  propertyId: string,
  tasks: StaffUserData['grants'] = [],
) {
  const local = roles.filter((r) => r.propertyId === propertyId);
  const director = local.some((r) => r.role === 'director');
  const grants = local.filter((r) =>
    director
      ? r.role === 'director'
      : managementRoles.includes(r.role) || (r.role === 'hotel_manager' && !r.outletId),
  );
  const readers =
    director || !local.length
      ? []
      : [
          ...local.filter((r) => r.role === 'accountant'),
          ...tasks.filter((g) => g.propertyId === propertyId && g.tasks.includes('team.read')),
        ];
  return { grants, director, readers, allowed: !!(grants.length || readers.length) };
}

export function teamScope(
  roles: StaffUserData['roles'],
  propertyId: string,
  testing = false,
  tasks: StaffUserData['grants'] = [],
) {
  const { grants, director, readers, allowed } = teamAccess(roles, propertyId, tasks);
  if (!allowed) throw new ForbiddenException('Staff directory access is required.');
  const readOnly = director || !grants.length;
  // A directory grant can widen the list, never the scope of a write or a personal contact.
  const access = [...grants, ...readers];
  const full = access.some((r) => !r.outletId);
  const outlets = [...new Set(access.flatMap((r) => (r.outletId ? [r.outletId] : [])))];
  const privileged = grants.some((r) => !r.outletId);
  const assigned = grants.flatMap((r) => (r.outletId ? [r.outletId] : []));
  const manageFull = !readOnly && privileged;
  const managedOutlets = readOnly ? [] : assigned;
  const canViewContact = (assignments: { outletId: string | null }[]) =>
    privileged || assignments.some((r) => r.outletId && assigned.includes(r.outletId));
  const admin = grants.some(
    (r) => !r.outletId && ['group_admin', 'property_admin'].includes(r.role),
  );
  const owner = grants.some((r) => !r.outletId && r.role === 'group_admin');
  if (testing && !owner) throw new ForbiddenException();
  const assignable = readOnly
    ? []
    : [
        ...operatingRoles,
        ...(admin
          ? ['accountant', 'supervisor']
          : grants.some((r) => r.role === 'hotel_manager')
            ? ['supervisor']
            : []),
        ...(owner ? ['hotel_manager', 'ceo'] : []),
        ...(testing ? ['director'] : []),
      ];
  const subordinate = [...assignable, ...(owner ? ['property_admin', 'director'] : [])];
  const covers = (outlet: string | null) =>
    manageFull || (!!outlet && managedOutlets.includes(outlet));
  const visible: Prisma.RoleAssignmentWhereInput = {
    propertyId,
    ...(!full && { outletId: { in: outlets } }),
  };
  const visibleUser: Prisma.UserWhereInput = {
    isTestAccount: testing,
    roleAssignments: { none: { role: 'group_admin' } },
    OR: [
      { roleAssignments: { some: visible } },
      ...(full ? [{ propertyId, roleAssignments: { none: {} } }] : []),
    ],
  };
  // A write affects the identity everywhere. Every assignment must be in scope.
  const writable: Prisma.UserWhereInput = {
    AND: [
      visibleUser,
      // A roleless invitation has no subordinate role to establish management authority.
      ...(grants.some((r) => r.role === 'hotel_manager') && !admin
        ? [{ roleAssignments: { some: { propertyId, role: { in: gmStaffRoles } } } }]
        : []),
      ...(!manageFull
        ? [{ roleAssignments: { some: { propertyId, outletId: { in: managedOutlets } } } }]
        : []),
      { OR: [{ propertyId }, { propertyId: null }] },
      { OR: [{ staffDirectoryPropertyId: propertyId }, { staffDirectoryPropertyId: null }] },
      {
        scimExternalId: null,
        roleAssignments: {
          every: {
            propertyId,
            ...(!manageFull && { outletId: { in: managedOutlets } }),
            role: { in: subordinate },
          },
        },
      },
    ],
  };
  function checkGrant(role: string, outlet: string | null) {
    if (role === 'front_desk' && outlet)
      throw new ForbiddenException('Choose property-wide Reception access for Front Desk.');
    if (!assignable.includes(role) || !covers(outlet))
      throw new ForbiddenException('Choose an available role and outlet.');
  }
  return {
    readOnly,
    canViewContact,
    manageFull,
    managedOutlets,
    full,
    outlets,
    assignable,
    covers,
    visible,
    writable,
    visibleUser,
    owner,
    checkGrant,
  };
}

export function teamPermissions(
  roles: StaffUserData['roles'],
  p: string,
  config: Settings,
  testing = false,
  tasks: StaffUserData['grants'] = [],
) {
  const scope = teamScope(roles, p, testing, tasks);
  // Never combine a narrow export grant with a broader directory scope.
  const exporter = (outlet?: string) =>
    roles.some(
      (r) =>
        (!r.outletId || r.outletId === outlet) &&
        (permits(r.role, config, 'export') ||
          (r.role === 'property_admin' && config.profile === 'default')) &&
        ['manager', 'director', 'accountant', 'group_admin', 'property_admin'].includes(r.role),
    ) ||
    !!tasks?.some(
      (g) =>
        g.propertyId === p &&
        (!g.outletId || g.outletId === outlet) &&
        g.tasks.includes('team.export'),
    );
  const canExport = scope.full
    ? exporter()
    : scope.outlets.length > 0 && scope.outlets.every((o) => exporter(o));
  const history =
    canExport &&
    roles.some(
      (r) =>
        !r.outletId && ['director', 'group_admin', 'property_admin', 'manager'].includes(r.role),
    );
  return { ...scope, canExport, history };
}
