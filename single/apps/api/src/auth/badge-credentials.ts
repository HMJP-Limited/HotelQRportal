import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

// 24 decimal digits fit Code 128 set C at CR80 width. Only the digest is indexed.
// Use the encrypted QR credential to reproduce the same barcode on a reprint.
export function barcodeFor(credential: string) {
  const hash = createHash('sha256')
    .update('staff-card-v1:' + credential)
    .digest('hex');
  return (BigInt('0x' + hash) % 10n ** 24n).toString().padStart(24, '0');
}

export function barcodeDigest(code: string) {
  return createHash('sha256').update(code).digest('hex');
}

export function validateBadgePin(pin: string) {
  if (
    !/^[0-9]{6}$/.test(pin) ||
    /^(\d)\1{5}$/.test(pin) ||
    '01234567890123456789'.includes(pin) ||
    '98765432109876543210'.includes(pin)
  )
    throw new BadRequestException('Choose six digits without repeated or sequential numbers.');
}

export async function badgePinState(tx: Prisma.TransactionClient, userId: string) {
  const [row] = await tx.$queryRaw<{ pinHash: string | null }[]>`
    SELECT "pinHash" FROM staff_badge_pins WHERE "userId"=${userId}`;
  return row;
}

// Serialize issue, resend and PIN changes on the staff record, including first enrolment.
export async function lockBadgeOwner(tx: Prisma.TransactionClient, userId: string) {
  const [row] = await tx.$queryRaw<{ email: string; status: string; propertyId: string | null }[]>`
    SELECT email,status,"propertyId" FROM users WHERE id=${userId} FOR UPDATE`;
  if (row?.status !== 'active') throw new BadRequestException('Select an active staff member.');
  return row;
}

export async function saveBadgePin(
  tx: Prisma.TransactionClient,
  userId: string,
  hash: string | null,
) {
  await tx.$executeRaw`INSERT INTO staff_badge_pins ("userId","pinHash") VALUES (${userId},${hash})
    ON CONFLICT ("userId") DO UPDATE SET "pinHash"=EXCLUDED."pinHash","changedAt"=now()`;
  await tx.staffBadge.updateMany({
    where: { userId, revokedAt: null },
    data: { pinHash: hash ?? 'pending', pinChangedAt: new Date() },
  });
}
