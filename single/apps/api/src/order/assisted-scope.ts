import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export function assistedOutletScope(
  actor: StaffUserData,
  cashierOnly = false,
): Prisma.OutletWhereInput {
  return {
    OR: actor.roles
      .filter((assignment) =>
        cashierOnly
          ? assignment.role === 'cashier'
          : (assignment.role === 'group_admin' && !assignment.outletId) ||
            ASSISTED_ORDER_ROLES.some((role) => role === assignment.role),
      )
      .map(({ propertyId, outletId }) => ({ propertyId, ...(outletId ? { id: outletId } : {}) })),
  };
}

// Both reference lookup and rendering must use the role at the requested outlet.
export function documentScope(actor: StaffUserData, kind?: string): Prisma.OutletWhereInput {
  const station =
    kind === 'kot'
      ? 'kitchen'
      : kind === 'bot'
        ? 'bar'
        : kind === 'reconciliation'
          ? 'accountant'
          : null;
  if (!station) return assistedOutletScope(actor);
  return {
    OR: actor.roles
      .filter(
        (r) =>
          (r.role === 'group_admin' && !r.outletId) ||
          ['property_admin', 'manager', station].includes(r.role),
      )
      .map((r) => ({ propertyId: r.propertyId, ...(r.outletId ? { id: r.outletId } : {}) })),
  };
}
