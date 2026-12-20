import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
export type OutputSource = 'mobile' | 'desktop' | 'web' | 'save' | 'share';
export async function registerOutput(
  db: PrismaClient,
  actorId: string,
  propertyId: string,
  outletId: string,
  order: { id: string; number: string },
  kind: string,
  source: OutputSource,
  marked = false,
  station?: string,
) {
  const prep = kind === 'kot' || kind === 'bot';
  if (!prep) station = undefined;
  const id = createHash('sha256')
    .update(JSON.stringify(['print-original-v1', propertyId, outletId, order.id, kind]))
    .digest('hex');
  const metadata = {
    actorType: 'staff',
    actorId,
    propertyId,
    targetType: kind,
    targetId: order.id,
    after: { outletId, source, number: order.number, ...(station ? { station } : {}) },
  };
  // Serialize combined web/desktop tickets with split Android originals across processes.
  if (prep && !marked && db.$transaction) {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      const existing = await tx.auditLog.findMany({
        where: {
          propertyId,
          targetType: kind,
          targetId: { in: [order.id, order.number] },
          action: { in: ['document.original_reserved', 'document.submitted'] },
        },
        select: { after: true },
      });
      const repeat = existing.some((r) => overlapsStation(r.after, station));
      await tx.auditLog.create({
        data: {
          ...metadata,
          id: repeat ? randomUUID() : station ? id + '-' + station : id,
          action: repeat ? 'document.repeat_detected' : 'document.original_reserved',
        },
      });
      return { repeat };
    });
  }
  if (!marked) {
    const prior = await db.auditLog.findFirst({
      where: {
        propertyId,
        targetType: kind,
        targetId: { in: [order.id, order.number] },
        action: 'document.submitted',
      },
      select: { id: true },
    });
    if (!prior) {
      const inserted = await db.auditLog.createMany({
        skipDuplicates: true,
        data: [{ ...metadata, id, action: 'document.original_reserved' }],
      });
      if (inserted.count === 1) return { repeat: false };
    }
  }
  await db.auditLog.create({
    data: {
      ...metadata,
      id: randomUUID(),
      action: marked ? 'document.copy_requested' : 'document.repeat_detected',
    },
  });
  return { repeat: true };
}

export function overlapsStation(after: unknown, station?: string) {
  const prior = (after as { station?: string } | null)?.station;
  return !station || !prior || prior === station;
}

// Secondary documents are mutable. A new balance is a new issue, an identical
// snapshot printed at a different station is a copy. Never hash operator or PDF timestamps.
export async function registerSnapshot(
  db: PrismaClient,
  actorId: string,
  propertyId: string,
  outletId: string,
  kind: string,
  ref: string,
  snapshot: unknown,
) {
  const revision = createHash('sha256')
    .update(JSON.stringify([propertyId, outletId, kind, ref, snapshot]))
    .digest('hex');
  const metadata = {
    actorType: 'staff',
    actorId,
    propertyId,
    targetType: kind,
    targetId: ref,
    after: { outletId, number: ref, source: 'server', revision },
  };
  const result = await db.auditLog.createMany({
    skipDuplicates: true,
    data: [{ ...metadata, id: 'snapshot-' + revision, action: 'document.original_reserved' }],
  });
  if (!result.count)
    await db.auditLog.create({ data: { ...metadata, action: 'document.repeat_detected' } });
  return !result.count;
}
