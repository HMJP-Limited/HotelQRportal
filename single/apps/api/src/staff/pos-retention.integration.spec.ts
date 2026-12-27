import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { UpdateAdmin } from './pos-updates.controller.js';
import type { AuthService } from '../auth/auth.service.js';
it('requires host ownership and step-up and restarts grace on terminal references', async () => {
  const db = new PrismaClient(),
    p = randomUUID(),
    id = randomUUID(),
    user = randomUUID();
  const admin = new UpdateAdmin(db, { verifyStepUp: (s: string) => s === 'fresh' } as AuthService);
  const actor = {
    id: user,
    email: 'qa@example.invalid',
    name: 'QA',
    propertyId: p,
    roles: [{ role: 'group_admin', propertyId: p }],
  };
  const version = '1.0.0-rc.48.55';
  const run = { action: 'run', revision: 1 };
  try {
    await db.property.create({ data: { id: p, name: 'Retention QA ' + p } });
    await db.$executeRaw`INSERT INTO pos_retention(property_id,queue) VALUES (${p},jsonb_build_object(${version}::text,123))`;
    await expect(admin.retention({ ...actor, roles: [] }, p)).rejects.toThrow();
    await expect(admin.retain(actor, p, '', run)).rejects.toThrow();
    await expect(admin.retain(actor, p, 'fresh', { ...run, path: '/etc' })).rejects.toThrow();
    await expect(admin.retain(actor, p, 'fresh', run)).resolves.toEqual({ queued: true });
    await expect(admin.retain(actor, p, 'fresh', run)).rejects.toThrow();
    await db.staffDevice.create({
      data: {
        id,
        platform: 'windows',
        digest: randomUUID(),
        lastUser: user,
        propertyId: p,
        status: 'blocked',
      },
    });
    await db.$executeRaw`INSERT INTO pos_updates("deviceId",target,paused) VALUES (${id},${version},true)`;
    await db.$executeRaw`UPDATE pos_updates SET target=NULL WHERE "deviceId"=${id}`;
    expect(await admin.retention(actor, p)).toMatchObject({
      revision: 2,
      queue: {},
      requested: 'run',
    });
  } finally {
    await db.$executeRaw`DELETE FROM pos_retention WHERE property_id=${p}`;
    await db.$executeRaw`DELETE FROM pos_retention_log WHERE actor=${user}`;
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
