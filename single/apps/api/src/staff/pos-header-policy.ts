import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  defaultPosHeaderLayout,
  PosHeaderPolicyEditSchema,
  type PosHeaderPolicyEdit,
} from '@hotelqr/contracts';

type Tx = Prisma.TransactionClient;
export async function readPosHeader(tx: Tx, propertyId: string): Promise<PosHeaderPolicyEdit> {
  const [row] = await tx.$queryRaw<PosHeaderPolicyEdit[]>`
    SELECT revision, default_layout AS "defaultLayout", overrides
    FROM pos_header_policy WHERE property_id=${propertyId}
  `;
  return PosHeaderPolicyEditSchema.parse(
    row ?? {
      revision: 0,
      defaultLayout: defaultPosHeaderLayout,
      overrides: {},
    },
  );
}

export async function savePosHeader(
  tx: Tx,
  propertyId: string,
  actorId: string,
  edit: PosHeaderPolicyEdit,
) {
  await tx.$queryRaw`SELECT id FROM properties WHERE id=${propertyId} FOR UPDATE`;
  const before = await readPosHeader(tx, propertyId);
  if (edit.revision !== before.revision)
    throw new ConflictException('Header settings changed. Reload before saving.');
  const devices = Object.keys(edit.overrides);
  if (
    devices.length &&
    (await tx.staffDevice.count({
      where: { propertyId, platform: 'windows', status: 'approved', id: { in: devices } },
    })) !== devices.length
  )
    throw new BadRequestException('Choose approved Windows terminals from this hotel.');
  const after = { ...edit, revision: before.revision + 1 };
  await tx.$executeRaw`
    INSERT INTO pos_header_policy (property_id, revision, default_layout, overrides)
    VALUES (${propertyId}, ${after.revision}, ${after.defaultLayout}, ${JSON.stringify(after.overrides)}::jsonb)
    ON CONFLICT (property_id) DO UPDATE SET revision=EXCLUDED.revision,
      default_layout=EXCLUDED.default_layout, overrides=EXCLUDED.overrides
  `;
  await tx.auditLog.create({
    data: {
      propertyId,
      actorId,
      actorType: 'staff',
      action: 'desktop.header_layout',
      targetType: 'property',
      targetId: propertyId,
      before,
      after,
    },
  });
  return after;
}
