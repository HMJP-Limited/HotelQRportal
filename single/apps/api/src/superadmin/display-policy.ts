import { ConflictException, ForbiddenException } from '@nestjs/common';
import { defaultDeskPolicy, DeskPolicySchema, type DeskPolicy } from '@hotelqr/contracts';
import type { PrismaClient, Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';

async function stored(tx: Prisma.TransactionClient, propertyId: string) {
  const [row] = await tx.$queryRaw<
    { policy: unknown }[]
  >`SELECT policy FROM staff_display_policy WHERE property_id=${propertyId}`;
  return row ? DeskPolicySchema.parse(row.policy) : defaultDeskPolicy();
}

export async function displayPolicy(
  db: PrismaClient,
  user: StaffUserData,
  propertyId: string,
  input?: DeskPolicy,
) {
  const roles = input
    ? user.roles.filter((r) => r.role === 'group_admin' && !r.outletId)
    : user.roles;
  if (!roles.length || !(await resolveStaffTenantScope(db, roles)).propertyIds.has(propertyId))
    throw new ForbiddenException('A hotel assignment is required.');
  if (!input) return stored(db, propertyId);
  const policy = DeskPolicySchema.parse({ ...input, revision: input.revision + 1 });
  return db.$transaction(async (tx) => {
    const before = await stored(tx, propertyId);
    const conflict = () =>
      new ConflictException(
        'Appearance settings changed. Reload the saved settings before editing.',
      );
    if (before.revision !== input.revision) throw conflict();
    const count = await tx.$executeRaw`INSERT INTO staff_display_policy(property_id,policy,revision)
    VALUES (${propertyId},${JSON.stringify(policy)}::jsonb,${policy.revision})
    ON CONFLICT(property_id) DO UPDATE SET policy=excluded.policy, revision=excluded.revision
    WHERE staff_display_policy.revision=${input.revision}`;
    if (!count) throw conflict();
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorType: 'staff',
        propertyId,
        action: 'staff_portal.display_policy_changed',
        targetType: 'Property',
        targetId: propertyId,
        before,
        after: policy,
      },
    });
    return policy;
  });
}
