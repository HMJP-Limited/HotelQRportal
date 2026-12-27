import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

export const skuPlatform = 'hotel-sku';
export const skuAccess = z.enum(['standard', 'approved', 'disabled']);

export async function readSkuAccess(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  propertyId: string,
) {
  const [row] = await db.$queryRaw<
    { mode: string | null }[]
  >`SELECT settings->>'appAccess' AS mode FROM sku_options WHERE property_id=${propertyId}`;
  return skuAccess.parse(row?.mode ?? 'standard');
}

export async function checkSkuAccess(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  device: { id: string; propertyId: string; status: string },
) {
  const mode = await readSkuAccess(db, device.propertyId);
  if (mode === 'disabled') throw new ForbiddenException('Hotel SKU is disabled for this hotel.');
  if (mode === 'approved' && device.status !== 'approved')
    throw new ForbiddenException(
      'Device ' +
        device.id.slice(0, 8) +
        ' requires approval in QR Admin → Software & Devices → Hotel SKU. Sign in again after approval.',
    );
}
