import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import { randomUUID, createHash } from 'node:crypto';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { applyMovement } from '../catalog/store.controller.js';
import { firebase } from '../realtime/firebase.js';

const uuid = z.string().uuid();
const line = z
  .object({
    id: uuid,
    quantity: z.number().int().min(0).max(1000000),
    revision: z.number().int().nonnegative(),
    source: z.union([uuid, z.literal('shared')]),
    expected: z.number().int().nonnegative(),
    at: z.number().int().positive(),
  })
  .strict();
const note = z.string().trim().min(3).max(280);
const key = { id: uuid, previous: uuid.nullable() };
export const change = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('incident'),
      ...key,
      note,
      status: z.enum(['open', 'assigned', 'resolved']),
    })
    .strict(),
  z
    .object({
      type: z.literal('settlement'),
      ...key,
      note,
      status: z.enum(['open', 'assigned', 'resolved']),
    })
    .strict(),
  z
    .object({
      type: z.literal('assessment'),
      answers: z.array(z.number().int().min(0).max(3)).length(5),
    })
    .strict(),
  z
    .object({
      type: z.literal('checklist'),
      opening: z.boolean(),
      steps: z.array(z.string().max(120)).min(1).max(20),
    })
    .strict(),
  z
    .object({
      type: z.literal('stocktake'),
      ...key,
      rows: z.array(line).max(500),
      status: z.enum(['draft', 'review', 'posted', 'discarded']),
      note,
    })
    .strict(),
  z.object({ type: z.literal('test') }).strict(),
  z.object({ type: z.literal('opened'), id: uuid }).strict(),
]);
export function rights(actor: StaffUserData, propertyId: string, outletId: string) {
  const roles = actor.roles.filter(
    (r) =>
      r.propertyId === propertyId &&
      (!r.outletId || r.outletId === outletId) &&
      (r.role !== 'group_admin' || !r.outletId),
  );
  if (!roles.length) throw new ForbiddenException();
  const lead = roles.some((r) => ['group_admin', 'property_admin', 'manager'].includes(r.role));
  return {
    lead,
    finance: lead || roles.some((r) => r.role === 'accountant'),
    stock: roles.some((r) => !r.outletId && ['property_admin', 'group_admin'].includes(r.role)),
  };
}
const fields = {
  id: true,
  actorId: true,
  createdAt: true,
  action: true,
  after: true,
  targetType: true,
  targetId: true,
};
export async function board(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  outletId: string,
) {
  const p = rights(actor, propertyId, outletId);
  const keys = [
    'incident',
    'checklist',
    'assessment',
    ...(p.finance ? ['settlement'] : []),
    ...(p.stock ? ['stocktake'] : []),
  ];
  // Keep unresolved cases visible even when the 150-event history rolls over.
  // Follow an operator's own incident through supervisor handoff and resolution.
  const rows = await db.$queryRaw<
    {
      id: string;
      actorId: string;
      createdAt: Date;
      action: string;
      after: Prisma.JsonObject;
      targetType: string;
      targetId: string;
    }[]
  >`
 WITH scoped AS (
  SELECT id,"actorId","createdAt",action,after,"targetType","targetId",
    row_number() over (partition by action,"targetId" order by "createdAt" desc,id desc) as revision,
    bool_or("actorId"=${actor.id}) over(partition by action,"targetId") as participated
  FROM audit_logs
  WHERE "propertyId"=${propertyId} AND after->>'outletId'=${outletId}
    AND action=ANY(${keys.map((k) => 'station.' + k)}::text[])
 ), permitted AS (
 SELECT *,row_number() over(order by "createdAt" desc,id desc) as position
 FROM scoped WHERE ${p.lead} OR participated OR action='station.settlement'
 )
 SELECT id,"actorId","createdAt",action,after,"targetType","targetId" FROM permitted
 WHERE position<=150 OR (revision=1 AND after->>'status' IN ('open','assigned','review','draft'))
 ORDER BY "createdAt" DESC,id DESC`;
  const users = await db.user.findMany({
    where: { id: { in: rows.flatMap((r) => (r.actorId ? [r.actorId] : [])) } },
    select: { id: true, name: true },
  });
  return {
    ...p,
    rows: rows.map((r) => ({ ...r, operator: users.find((u) => u.id === r.actorId)?.name })),
  };
}
export async function changeStation(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  outletId: string,
  input: z.infer<typeof change>,
) {
  const p = rights(actor, propertyId, outletId);
  const { type } = input;
  const base = {
    actorId: actor.id,
    actorType: 'staff',
    propertyId,
    targetType: type,
    action: 'station.' + type,
  };
  const device = await db.staffRefreshSession.findFirst({
    where: { id: actor.familyId, userId: actor.id, revokedAt: null },
    select: { mobileDeviceId: true, mobilePushToken: true },
  });
  const deviceId = device?.mobileDeviceId ?? null;
  if (type === 'test' || type === 'opened') {
    if (!deviceId) throw new ForbiddenException();
    const trace = { ...base, targetType: 'device', targetId: deviceId };
    if (type === 'opened') {
      const original = await db.auditLog.findFirst({
        where: {
          ...trace,
          id: input.id,
          action: 'station.test',
          after: { path: ['outletId'], equals: outletId },
        },
      });
      if (!original) throw new ForbiddenException();
      return db.auditLog.createMany({
        skipDuplicates: true,
        data: [{ ...trace, id: 'ack-' + input.id, after: { outletId, test: input.id } }],
      });
    }
    const sender = firebase(),
      token = device?.mobilePushToken;
    if (!sender || !token?.startsWith('fcm:'))
      throw new ConflictException('Enable Firebase alerts on this device first.');
    const id = randomUUID(),
      after = { outletId, test: id };
    const lease = createHash('sha256')
      .update('test:' + deviceId + ':' + Math.floor(Date.now() / 60000))
      .digest('hex');
    if (
      !(
        await db.auditLog.createMany({
          skipDuplicates: true,
          data: [{ ...trace, id: lease, action: 'station.test_limit', after }],
        })
      ).count
    )
      throw new ConflictException('Wait one minute before testing again.');
    await db.auditLog.create({ data: { ...trace, id, after } });
    let status = 'failed';
    try {
      status = await sender.send(token.slice(4), { event: 'probe-' + id, outletId });
    } finally {
      await db.auditLog.create({ data: { ...trace, action: 'station.' + status, after } });
    }
    if (status !== 'accepted') throw new ConflictException('Register notifications again.');
    return { id, status };
  }
  return db.$transaction(
    async (tx) => {
      const targetId = 'id' in input ? input.id : randomUUID();
      let data: Prisma.InputJsonObject = { ...input, outletId, deviceId };
      if (type === 'assessment')
        data = { ...data, score: input.answers.filter((a, i) => a === [1, 0, 1, 0, 1][i]).length };
      if ('previous' in input) {
        if ((type === 'stocktake' && !p.stock) || (type === 'settlement' && !p.finance))
          throw new ForbiddenException();
        const lock = JSON.stringify([propertyId, outletId, type, targetId]);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
        const latest = await tx.auditLog.findFirst({
          where: {
            propertyId,
            targetId,
            action: base.action,
            after: { path: ['outletId'], equals: outletId },
          },
          orderBy: { createdAt: 'desc' },
        });
        if ((latest?.id ?? null) !== input.previous)
          throw new ConflictException('Updated by another station. Refresh and review.');
        const old = latest?.after as Record<string, unknown> | undefined;
        if (type === 'stocktake') {
          if (
            old?.status === 'posted' ||
            old?.status === 'discarded' ||
            (!input.rows.length && input.status !== 'discarded') ||
            new Set(input.rows.map((r) => r.id)).size !== input.rows.length ||
            input.rows.some((r) => r.source !== 'shared' && r.source !== outletId)
          )
            throw new ConflictException('Review the worksheet.');
          if (input.status === 'posted') {
            if (old?.status !== 'review' || latest?.actorId === actor.id)
              throw new ForbiddenException(
                'A different administrator must approve this worksheet.',
              );
            const rows = line.array().parse(old.rows);
            if (JSON.stringify(rows) !== JSON.stringify(input.rows))
              throw new ConflictException('The submitted counts changed.');
            for (const row of rows.sort((a, b) => a.id.localeCompare(b.id))) {
              const item = await tx.menuItem.findFirst({
                where: { id: row.id, propertyId, stockTracked: true },
                select: { id: true },
              });
              const independent = await tx.outletMenuItem.findFirst({
                where: { menuItemId: row.id, outletId, stockMode: 'outlet' },
              });
              if (!item || !!independent !== (row.source === outletId))
                throw new ConflictException('Check the current stock location.');
              await applyMovement(tx, row.id, actor, {
                kind: 'count',
                source: row.source,
                revision: row.revision,
                quantity: row.quantity,
                unitsPerPack: 1,
                reason: input.note,
                requestId: randomUUID(),
              });
            }
          }
        } else {
          if (
            type === 'settlement' &&
            !(await tx.settlementLine.findFirst({ where: { id: targetId, outletId } }))
          )
            throw new NotFoundException();
          if (
            (!latest && input.status !== 'open') ||
            (latest && !p.lead && !(type === 'settlement' && input.status === 'open'))
          )
            throw new ForbiddenException();
          data = {
            ...data,
            assigned:
              input.status === 'open'
                ? null
                : input.status === 'assigned'
                  ? actor.id
                  : ((old?.assigned as string) ?? null),
            due:
              !old || (old.status === 'resolved' && input.status === 'open')
                ? Date.now() +
                  ((
                    await tx.$queryRaw<
                      { minutes: number }[]
                    >`SELECT minutes FROM mobile_supervisor_settings WHERE "outletId"=${outletId}`
                  )[0]?.minutes || 15) *
                    60000
                : (old.due as number),
          };
        }
      }
      return tx.auditLog.create({ data: { ...base, targetId, after: data }, select: fields });
    },
    { timeout: type === 'stocktake' ? 90000 : 20000 },
  );
}
