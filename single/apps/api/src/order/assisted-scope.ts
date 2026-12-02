import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export function assistedOutletScope(actor: StaffUserData): Prisma.OutletWhereInput {
  return {
    OR: actor.roles
      .filter(
        (assignment) =>
          (assignment.role === 'group_admin' && !assignment.outletId) ||
          ASSISTED_ORDER_ROLES.some((role) => role === assignment.role),
      )
      .map(({ propertyId, outletId }) => ({ propertyId, ...(outletId ? { id: outletId } : {}) })),
  };
}
