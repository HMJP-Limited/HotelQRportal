import { z } from 'zod';
import { randomBytes, randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { ReportCrypto } from '../reports/report-storage.js';
import { tokenHash } from '../reports/report-mail.js';
import { empty } from './calendar.js';
export const enrollment = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(90)
      .regex(/^[^\r\n]+$/),
    email: z.string().trim().email().max(254).toLowerCase(),
    memberCode: z.string().trim().max(60),
    evidence: z.string().trim().min(5).max(180),
    permission: z.literal(true),
  })
  .strict();
export const optOut = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const details = enrollment.extend({ token: optOut.shape.token });
export function publicOrigin() {
  const raw =
    process.env.GREETINGS_GUEST_ORIGIN ||
    process.env.GUEST_ORIGIN ||
    (process.env.HOTEL_BRAND_DOMAIN ? 'https://' + process.env.HOTEL_BRAND_DOMAIN : '');
  try {
    const url = new URL(raw);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
      return url.origin;
  } catch {
    return '';
  }
  return '';
}
export async function enroll(
  db: PrismaClient,
  crypto: ReportCrypto,
  propertyId: string,
  actorId: string,
  data: z.infer<typeof enrollment>,
) {
  const record = enrollment.parse(data);
  const id = randomUUID(),
    token = randomBytes(32).toString('base64url');
  const member = record.memberCode
    ? await db.loyaltyAccount.findFirst({
        where: { propertyId, memberCode: record.memberCode, status: 'active' },
        select: { id: true },
      })
    : null;
  if (record.memberCode && !member)
    throw new ConflictException('Check the active member code for this hotel.');
  const detailsEnc = crypto.encrypt(
    JSON.stringify({ ...record, token }),
    propertyId + ':greeting-contact:' + id,
  );
  try {
    await db.$transaction([
      db.greetingContact.create({
        data: {
          id,
          propertyId,
          addressHash: tokenHash(record.email),
          detailsEnc,
          tokenHash: tokenHash(token),
          memberId: member?.id,
        },
      }),
      db.auditLog.create({
        data: {
          propertyId,
          actorId,
          actorType: 'staff',
          targetId: id,
          targetType: 'greeting_contact',
          action: 'greetings.email_permission_v1',
        },
      }),
    ]);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
      throw new ConflictException(
        'This email or member already has a permission record. Withdrawn addresses are suppressed.',
      );
    throw e;
  }
  return { id };
}
export async function withdraw(
  db: PrismaClient,
  propertyId: string,
  by: { id: string; actorId: string } | { token: string },
) {
  const staff = 'id' in by;
  await db.$transaction(async (tx) => {
    const row = await tx.greetingContact.findFirst({
      where: { propertyId, ...(staff ? { id: by.id } : { tokenHash: tokenHash(by.token) }) },
      select: { id: true },
    });
    if (!row)
      throw new ConflictException('This preference link is unavailable. Contact the hotel.');
    const updated = await tx.greetingContact.updateMany({
      where: { propertyId, id: row.id, withdrawnAt: null },
      data: { withdrawnAt: new Date(), detailsEnc: null, memberId: null },
    });
    if (updated.count)
      await tx.auditLog.create({
        data: {
          propertyId,
          actorId: staff ? by.actorId : null,
          actorType: staff ? 'staff' : 'guest',
          targetId: row.id,
          targetType: 'greeting_contact',
          action: 'greetings.email_withdrawn',
        },
      });
  });
  return { withdrawn: true };
}
export async function contacts(
  db: PrismaClient,
  crypto: ReportCrypto,
  propertyId: string,
  blocked: Set<string | null>,
  onlyId?: string,
) {
  const rows = await db.greetingContact.findMany({
    where: { propertyId, withdrawnAt: null, id: onlyId },
    orderBy: { id: 'asc' },
  });
  const active = new Set(
    (
      await db.loyaltyAccount.findMany({
        where: {
          propertyId,
          status: 'active',
          id: { in: rows.flatMap((r) => (r.memberId ? [r.memberId] : [])) },
        },
        select: { id: true },
      })
    ).map((m) => m.id),
  );
  return rows.map((r) => {
    const info = details.parse(
      JSON.parse(crypto.decrypt(r.detailsEnc!, propertyId + ':greeting-contact:' + r.id)),
    );
    return {
      id: r.id,
      name: info.name,
      email: info.email,
      status: r.memberId ? 'loyalty' : 'guest',
      hash: r.addressHash,
      prefs: empty,
      unavailable: blocked.has(r.addressHash) || !!(r.memberId && !active.has(r.memberId)),
      token: info.token,
      grantedAt: r.grantedAt,
      evidence: info.evidence,
      memberCode: info.memberCode,
    };
  });
}
