import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const operatingRoles = ['stock_keeper', 'waiter', 'bar', 'cashier', 'front_desk', 'kitchen', 'runner'];
export function teamScope(roles: StaffUserData['roles'], propertyId: string, testing = false) {
  const director = roles.some((r) => r.role === 'director');
  const grants = roles.filter(
    (r) =>
      r.propertyId === propertyId &&
      (director
        ? r.role === 'director'
        : ['group_admin', 'property_admin', 'manager'].includes(r.role)),
  );
  if (!grants.length)
    throw new ForbiddenException('Staff access requires a manager or Director assignment.');
  const full = grants.some((r) => !r.outletId);
  const outlets = grants.flatMap((r) => (r.outletId ? [r.outletId] : []));
  const admin = grants.some(
    (r) => !r.outletId && ['group_admin', 'property_admin'].includes(r.role),
  );
  const owner = grants.some((r) => !r.outletId && r.role === 'group_admin');
  if (testing && !owner) throw new ForbiddenException();
  const assignable = director
    ? []
    : [
        ...operatingRoles,
        ...(admin ? ['accountant', 'manager'] : []),
        ...(testing ? ['director'] : []),
      ];
  const subordinate = [...assignable, ...(owner ? ['property_admin', 'director'] : [])];
  const covers = (outlet: string | null) => full || (!!outlet && outlets.includes(outlet));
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
      { OR: [{ propertyId }, { propertyId: null }] },
      { OR: [{ staffDirectoryPropertyId: propertyId }, { staffDirectoryPropertyId: null }] },
      {
        scimExternalId: null,
        roleAssignments: { every: { ...visible, role: { in: subordinate } } },
      },
    ],
  };
  function checkGrant(role: string, outlet: string | null) {
    if (!assignable.includes(role) || !covers(outlet))
      throw new ForbiddenException('Choose an available role and outlet.');
  }
  return {
    director,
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
