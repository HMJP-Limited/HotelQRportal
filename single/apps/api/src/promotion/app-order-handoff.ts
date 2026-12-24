import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';

export const appOutletTypes = ['restaurant', 'bar', 'lobby_bar', 'pool_bar'];
export const appOrderToken = /^[A-Za-z0-9_-]{43}$/;
export const handoffDigest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function issueAppOrderLink(
  db: Prisma.TransactionClient,
  propertyId: string,
  origin: string,
) {
  const now = new Date();
  if (
    !(await db.outlet.count({
      where: { propertyId, status: 'active', type: { in: appOutletTypes } },
    }))
  )
    return origin;
  const token = randomBytes(32).toString('base64url');
  await db.appOrderHandoff.deleteMany({ where: { propertyId, expiresAt: { lte: now } } });
  await db.appOrderHandoff.create({
    data: { propertyId, digest: handoffDigest(token), expiresAt: new Date(+now + 30 * 60000) },
  });
  return new URL('/app-order/' + token, origin).toString();
}
