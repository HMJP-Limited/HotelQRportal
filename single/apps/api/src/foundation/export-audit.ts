import { currentTenantScope } from '../prisma/tenant-context.js';
import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';

// The protected transaction rolls back on denial. Write evidence afterwards,
// using only the authenticated actor, requested property and a fixed action.
export async function auditExport<T>(
  db: PrismaClient,
  actor: { id: string; propertyId: string | null; roles: { propertyId: string }[] },
  propertyId: string,
  action: 'lodging.report.export' | 'guest.export' | 'guest.release' | 'pilot.export' | null,
  perform: () => Promise<T>,
): Promise<T> {
  try {
    return await perform();
  } catch (error) {
    if (action && error instanceof ForbiddenException) {
      // A foreign request must never create a record in another hotel's audit trail.
      const ids =
        currentTenantScope()?.propertyIds ?? new Set(actor.roles.map((r) => r.propertyId));
      const foreign = !ids.has(propertyId);
      const auditProperty = foreign
        ? actor.propertyId && ids.has(actor.propertyId)
          ? actor.propertyId
          : [...ids].sort()[0]
        : propertyId;
      await db.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId: auditProperty,
          targetId: foreign ? propertyId : null,
          action: action + '.denied',
          targetType: 'RestrictedExport',
          reason: 'Access denied',
        },
      });
    }
    throw error;
  }
}
