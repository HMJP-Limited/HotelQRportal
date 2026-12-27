import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { assertGrantOwner } from '../staff/tasks.js';
import { z } from 'zod';

const identity = { id: z.string().uuid(), revision: z.number().int().positive() };
const fields = {
  label: z.string().trim().min(2).max(96),
  category: z.string().trim().min(1).max(48),
  login: z.string().max(320),
  secret: z.string().min(1).max(16384),
  notes: z.string().max(4000),
};
const edit = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), ...fields }),
  z.strictObject({ action: z.literal('replace'), ...identity, ...fields }),
  z.strictObject({ action: z.literal('reveal'), ...identity }),
  z.strictObject({ action: z.literal('delete'), ...identity }),
]);

// A separate, property-bound key and per-record authenticated context prevent moving
// encrypted values between records, versions or hotels. Only public labels are indexed.
export async function credentials(
  db: PrismaClient,
  p: string,
  actor: StaffUserData,
  input?: unknown,
) {
  await assertGrantOwner(db, actor, p);
  if (input === undefined) {
    const entries =
      await db.$queryRaw`select id,label,category,revision,updated_at as updated from project_credentials where property_id=${p} order by label`;
    const history = await db.auditLog.findMany({
      where: { propertyId: p, targetType: 'project_credential' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, actorId: true, action: true, createdAt: true, after: true },
    });
    const people = await db.user.findMany({
      where: { id: { in: history.flatMap((r) => (r.actorId ? [r.actorId] : [])) } },
      select: { id: true, name: true },
    });
    return {
      entries,
      history: history.map((r) => ({
        ...r,
        actor: people.find((x) => x.id === r.actorId)?.name || r.actorId,
      })),
    };
  }
  const parsed = edit.safeParse(input);
  if (!parsed.success) throw new BadRequestException('Check the credential fields.');
  const x = parsed.data;
  const id = x.action === 'add' ? randomUUID() : x.id;
  const root = Buffer.from(process.env.MFA_ENCRYPTION_KEY ?? '', 'base64');
  if (root.length !== 32) throw new ServiceUnavailableException('Vault key unavailable.');
  const key = Buffer.from(hkdfSync('sha256', root, p, 'HotelQR/project-vault/v1', 32));
  root.fill(0);
  const aad = (rev: number) => Buffer.from(JSON.stringify([p, id, rev]));
  try {
    return await db.$transaction(async (tx) => {
      const [record] = await tx.$queryRaw<
        Array<{ encrypted: string; revision: number; label: string }>
      >`
     select encrypted,revision,label from project_credentials where property_id=${p} and id=${id} for update`;
      if (x.action !== 'add' && record?.revision !== x.revision)
        throw new ConflictException('The entry changed. Refresh and retry.');
      const rev = (record?.revision ?? 0) + 1;
      let result: Record<string, string> | null = null;
      if (x.action === 'reveal') {
        try {
          const packed = Buffer.from(record.encrypted, 'base64');
          const cipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, 12));
          cipher.setAAD(aad(record.revision));
          cipher.setAuthTag(packed.subarray(12, 28));
          result = JSON.parse(
            Buffer.concat([cipher.update(packed.subarray(28)), cipher.final()]).toString(),
          );
        } catch {
          throw new ConflictException('Could not verify the saved credential.');
        }
      } else if (x.action === 'delete') {
        await tx.$executeRaw`delete from project_credentials where property_id=${p} and id=${id}`;
      } else {
        const iv = randomBytes(12),
          cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(aad(rev));
        const encrypted = Buffer.concat([
          cipher.update(JSON.stringify({ login: x.login, secret: x.secret, notes: x.notes })),
          cipher.final(),
        ]);
        const packed = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
        if (x.action === 'add') {
          const inserted =
            await tx.$executeRaw`insert into project_credentials(id,property_id,label,category,encrypted) values(${id},${p},${x.label},${x.category},${packed}) on conflict do nothing`;
          if (!inserted) throw new ConflictException('Choose a different label.');
        } else {
          await tx.$executeRaw`update project_credentials set label=${x.label},category=${x.category},encrypted=${packed},revision=${rev},updated_at=now() where property_id=${p} and id=${id}`;
        }
      }
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: p,
          targetType: 'project_credential',
          targetId: id,
          action: 'vault.' + x.action,
          after: {
            label: 'label' in x ? x.label : record.label,
            revision: 'label' in x ? rev : record.revision,
          },
        },
      });
      return result ?? { ok: true };
    });
  } finally {
    key.fill(0);
  }
}
