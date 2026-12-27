import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  checkVersion,
  releaseFields,
  orderedVersions,
  type Release,
} from '../auth/staff-release.js';
import { defaults, inWindow, settings } from './pos-release.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export const rolloutSchema = z
  .object({
    policy: settings,
    immediate: z.boolean(),
    audience: z.enum(['all', 'selected']),
    devices: z.array(z.string().uuid()).max(500),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    notes: z.string().trim().max(500),
  })
  .strict()
  .refine((v) => (v.audience === 'selected' ? v.devices.length > 0 : !v.devices.length));
export const publication = releaseFields
  .extend({ rollout: rolloutSchema.optional() })
  .refine(orderedVersions);
export const readiness = z
  .object({
    pending: z.boolean(),
    printing: z.boolean(),
    health: z
      .object({
        batteryPct: z.number().int().min(0).max(100).optional(),
        powerSave: z.boolean().optional(),
        station: z.enum(['all', 'bar', 'general', 'hot', 'cold', 'pastry']).optional(),
        startupMs: z.number().int().nonnegative().max(86400000).optional(),
        unresolved: z.number().int().nonnegative().optional(),
        acknowledgedAt: z.number().int().positive().optional(),
        lastPushAt: z.number().int().positive().optional(),
        lastOpenedAt: z.number().int().positive().optional(),
        blockedChannels: z.number().int().min(0).max(10000).optional(),
        printReview: z.number().int().min(0).max(100000).optional(),
        signalMs: z.number().int().min(0).max(120000).optional(),
        incident: z.enum(['paper', 'payment', 'network', 'device', 'resolved']).optional(),
        incidentAt: z.number().int().positive().optional(),
        lastExit: z.enum(['normal', 'memory', 'runtime']).optional(),
        exitAt: z.number().int().positive().optional(),
        probe: z
          .object({
            id: z.string().uuid(),
            result: z.enum(['ready', 'check', 'unknown', 'no route']),
          })
          .strict()
          .optional(),
        freeMB: z.number().int().min(0).max(10000000),
        notifications: z.boolean(),
        routes: z
          .array(
            z
              .object({
                route: z.enum(['receipt', 'kitchen', 'bar']),
                primary: z.enum(['online', 'check', 'system', 'unverified']),
                backup: z.enum(['online', 'check', 'none', 'unverified']),
                confirmed: z.boolean().optional(),
                checkedAt: z.number().int().positive(),
              })
              .strict(),
          )
          .max(3)
          .optional(),
        p95Ms: z.number().int().min(0).max(86400000).optional(),
        printMs: z.number().int().min(0).max(86400000).optional(),
        waiting: z.number().int().min(0).max(100000),
        installation: z.enum(['idle', 'downloading', 'verified', 'failed', 'installed']),
      })
      .strict()
      .optional(),
  })
  .strict();
type Rollout = z.infer<typeof rolloutSchema>;
type Policy = Release & { rollout: Rollout | null };

export async function mobilePolicies(db: Pick<PrismaClient, '$queryRaw'>, property: string) {
  return db.$queryRaw<
    Policy[]
  >`SELECT platform,minimum,latest,url,rollout FROM staff_releases WHERE "propertyId"=${property}`;
}

// Never accept a device, tenant or installed version supplied in the check-in body.
export async function checkMobileUpdate(
  db: PrismaClient,
  actor: StaffUserData,
  body: z.infer<typeof readiness>,
) {
  const propertyId = actor.propertyId;
  if (!propertyId || !actor.familyId) throw new ForbiddenException();
  const session = await db.staffRefreshSession.findFirst({
    where: {
      id: actor.familyId,
      userId: actor.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      idleUntil: { gt: new Date() },
    },
    select: { mobileDeviceId: true, mobilePlatform: true, mobileVersion: true },
  });
  if (
    !session?.mobileDeviceId ||
    !session.mobileVersion ||
    !['android', 'ios'].includes(session.mobilePlatform ?? '')
  )
    throw new ForbiddenException();
  const device = await db.staffDevice.findFirst({
    where: {
      id: session.mobileDeviceId,
      propertyId,
      platform: session.mobilePlatform!,
      status: { not: 'blocked' },
    },
    select: {
      id: true,
      status: true,
      property: { select: { approvedMobileOnly: true, timeZone: true } },
    },
  });
  if (!device || (device.property.approvedMobileOnly && device.status !== 'approved'))
    throw new ForbiddenException();
  const row = (await mobilePolicies(db, propertyId)).find(
    (v) => v.platform === session.mobilePlatform,
  );
  const rollout = row?.rollout ? rolloutSchema.parse(row.rollout) : null;
  const policy = rollout?.policy ?? defaults;
  const installed = session.mobileVersion;
  const diagnostic =
    body.health && device.status === 'approved' && session.mobilePlatform === 'android'
      ? await db.auditLog.findFirst({
          where: {
            propertyId,
            action: 'mobile.diagnostic',
            targetId: device.id,
            createdAt: { gt: new Date(Date.now() - 3600000) },
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, after: true },
        })
      : null;
  const shiftOpen = body.health
    ? !!(await db.tillShift.count({
        where: { closedAt: null, cashierId: actor.id, businessDay: { propertyId } },
      }))
    : undefined;
  const restart =
    diagnostic &&
    (diagnostic.after as { check?: string } | null)?.check === 'restart' &&
    !body.pending &&
    !body.printing &&
    shiftOpen === false;
  const offer =
    row &&
    checkVersion(
      { platform: row.platform, latest: row.latest, minimum: row.minimum, url: row.url },
      installed,
    );
  const eligible =
    !rollout ||
    rollout.audience === 'all' ||
    (device.status === 'approved' && rollout.devices.includes(device.id));
  const target = eligible && row ? row.latest : null;
  let status = 'current';
  if (!target) status = 'unassigned';
  else if (offer) {
    if (!policy.enabled) status = 'paused';
    else if (body.printing) status = 'printing';
    else if (body.pending) status = 'pending';
    else if (rollout && !rollout.immediate && !inWindow(policy, device.property.timeZone))
      status = 'scheduled';
    else if (
      shiftOpen ??
      (await db.tillShift.count({
        where: { closedAt: null, cashierId: actor.id, businessDay: { propertyId } },
      }))
    )
      status = 'open_shift';
    else status = 'ready';
  }
  await db.$executeRaw`INSERT INTO staff_update_status ("deviceId",version,target,status,health) VALUES (${device.id},${installed},${target},${status},${JSON.stringify(body.health ?? null)}::jsonb)
 ON CONFLICT ("deviceId") DO UPDATE SET version=excluded.version,target=excluded.target,status=excluded.status,health=excluded.health,"seenAt"=now()`;
  return {
    status,
    target,
    shiftOpen,
    ...(restart ? { restart: diagnostic.id } : {}),
    ...(diagnostic && diagnostic.id !== body.health?.probe?.id ? { probe: diagnostic.id } : {}),
    minutes: policy.minutes,
    window:
      status === 'scheduled'
        ? policy.start + '–' + policy.end + ' ' + device.property.timeZone
        : undefined,
    ...(status === 'ready' && offer
      ? { url: offer.url, notes: rollout?.notes, sha256: rollout?.sha256 }
      : {}),
  };
}
