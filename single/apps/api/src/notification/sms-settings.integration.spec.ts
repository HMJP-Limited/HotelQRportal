import { it, expect, afterAll, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { SmsSettingsService } from './sms-settings.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { SaveSmsChannelSchema } from '@hotelqr/contracts';
const db = new PrismaClient();
let propertyId = '';
afterAll(async () => {
  vi.unstubAllGlobals();
  if (propertyId) await db.property.delete({ where: { id: propertyId } });
  await db.$disconnect();
});
it('persists encrypted credentials, atomically rejects concurrent saves, and verifies receipt against a migrated database', async () => {
  const property = await db.property.create({ data: { name: 'SMS verification fixture' } });
  propertyId = property.id;
  expect(property.allergensEnabled).toBe(true);
  const config = new ConfigService();
  const service = new SmsSettingsService(
    db,
    config,
    new PhoneEncryptionService(config),
    { sendSms: vi.fn() } as never,
    { log: vi.fn() } as never,
  );
  const actor = {
    id: 'owner-fixture',
    email: 'owner@example.test',
    name: 'Owner',
    propertyId,
    roles: [],
  };
  const input = SaveSmsChannelSchema.parse({
    provider: 'termii',
    enabled: false,
    revision: 0,
    config: { senderId: 'HotelQR' },
    credential: 'fixture-provider-secret',
  });
  await service.save(propertyId, input, actor);
  const update = { ...input, credential: undefined, revision: 1 };
  const races = await Promise.allSettled([
    service.save(propertyId, update, actor),
    service.save(propertyId, update, actor),
  ]);
  expect(races.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(races.filter((r) => r.status === 'rejected')).toHaveLength(1);
  let code = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      code = JSON.parse(init.body).sms.match(/verification: (\d{8})/)[1];
      return { ok: true, json: async () => ({ message_id: 'fixture' }) };
    }),
  );
  await service.test(propertyId, actor, { phone: '+2348012345678', message: '' });
  await service.verify(propertyId, actor, code);
  const view = await service.view(propertyId);
  expect(view.verified).toBe(true);
  expect(JSON.stringify(view)).not.toContain('fixture-provider-secret');
  await service.save(
    propertyId,
    { ...input, credential: undefined, revision: view.revision, enabled: true },
    actor,
  );
  expect((await db.smsChannelConfig.findUniqueOrThrow({ where: { propertyId } })).enabled).toBe(
    true,
  );
});
