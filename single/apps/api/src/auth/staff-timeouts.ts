import { UnauthorizedException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DEFAULT_STAFF_TIMEOUTS, StaffTimeoutPolicySchema } from '@hotelqr/contracts';

export async function readStaffTimeouts(db: Prisma.TransactionClient, propertyId?: string | null) {
  const row = propertyId
    ? await db.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: { staffTimeoutPolicy: true, staffTimeoutRevision: true },
      })
    : null;
  return {
    policy: row?.staffTimeoutPolicy
      ? StaffTimeoutPolicySchema.parse(row.staffTimeoutPolicy)
      : DEFAULT_STAFF_TIMEOUTS,
    revision: row?.staffTimeoutRevision ?? 0,
  };
}

// Each new session family keeps its clock on the first refresh row, including after rotation.
export async function sessionDeadline(
  db: Prisma.TransactionClient,
  userId: string,
  familyId: string,
  activity = false,
): Promise<{ familyId: string; idleUntil: number; expiresAt: number }> {
  const now = new Date();
  const root = await db.staffRefreshSession.findUnique({
    where: { id: familyId },
    select: { userId: true, idleMinutes: true, idleUntil: true, expiresAt: true, revokedAt: true },
  });
  const expired = () => new UnauthorizedException('Staff session expired. Sign in again.');
  if (
    !root ||
    root.userId !== userId ||
    root.revokedAt ||
    !root.idleUntil ||
    !root.idleMinutes ||
    root.idleUntil <= now ||
    root.expiresAt <= now
  )
    throw expired();
  let idleUntil = root.idleUntil;
  if (activity) {
    idleUntil = new Date(
      Math.min(root.expiresAt.getTime(), now.getTime() + root.idleMinutes * 60_000),
    );
    const updated = await db.staffRefreshSession.updateMany({
      where: {
        id: familyId,
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
        idleUntil: { gt: now, lte: idleUntil },
      },
      data: { idleUntil },
    });
    if (!updated.count) return sessionDeadline(db, userId, familyId);
  }
  return { familyId, idleUntil: idleUntil.getTime(), expiresAt: root.expiresAt.getTime() };
}
