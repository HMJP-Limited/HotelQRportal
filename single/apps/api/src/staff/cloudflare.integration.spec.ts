import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { CloudflareController } from './cloudflare.controller.js';
import { retiredUrls } from './retired-setup.js';
const db = new TenantPrismaClient();
const p = randomUUID(),
  actor = {
    id: randomUUID(),
    propertyId: p,
    name: 'Owner',
    email: 'test@example.test',
    roles: [{ role: 'group_admin', propertyId: p }],
  };
const api = new CloudflareController(
  db,
  { verifyStepUp: (s: string) => s === 'ok' } as never,
  new ConfigService({
    nodeEnv: 'test',
    privacy: { encryptionKey: Buffer.alloc(32, 9).toString('base64') },
  }),
);
const token = 'test-' + randomUUID(),
  zone = 'b'.repeat(32);
const save = { action: 'save', token, zone, revision: 0 };
const purge = { action: 'purge', confirm: 'retired-auto-setup', revision: 1 };
const write = (body: unknown) => api.write(actor, p, 'ok', body);
const request = vi.fn(async (url: string, init: RequestInit) => {
  expect(init.redirect).toBe('error');
  if (url === 'https://api.cloudflare.com/client/v4/user/tokens/verify')
    return Response.json({ success: true, result: { status: 'active' } });
  expect(url).toBe('https://api.cloudflare.com/client/v4/zones/' + zone + '/purge_cache');
  return Response.json({ success: true, result: { id: zone } });
});
beforeAll(async () => {
  if (!new URL(process.env.DATABASE_URL ?? '').pathname.endsWith('_test'))
    throw Error('Test database required');
  vi.stubGlobal('fetch', request);
  await db.property.create({ data: { id: p, name: 'Cloudflare test' } });
  await db.user.create({
    data: { id: actor.id, propertyId: p, email: randomUUID() + '@example.test', name: 'Owner' },
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});
it('requires property authority, step up and a verified user token', async () => {
  await expect(api.read(actor, randomUUID())).rejects.toMatchObject({ status: 403 });
  await expect(
    api.read({ ...actor, roles: [{ role: 'manager', propertyId: p }] }, p),
  ).rejects.toMatchObject({ status: 403 });
  await expect(api.write(actor, p, '', save)).rejects.toMatchObject({ status: 403 });
  await expect(write({ ...save, zone: 'other/zone' })).rejects.toMatchObject({ status: 400 });
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(Response.json({ success: false, errors: [token] }));
  await expect(write(save)).rejects.toMatchObject({ status: 400 });
  expect((await api.read(actor, p)).configured).toBe(false);
});
it('encrypts credentials and only submits the frozen Auto Setup list after explicit confirmation', async () => {
  const state = await write(save);
  expect(JSON.stringify(state)).not.toContain(token);
  expect(state.configured).toBe(true);
  const row = await db.integrationSecret.findFirstOrThrow({ where: { propertyId: p } });
  expect(row.ciphertext).not.toContain(token);
  await expect(write({ ...purge, confirm: undefined })).rejects.toMatchObject({ status: 400 });
  await expect(write({ ...purge, files: ['https://example.com'] })).rejects.toMatchObject({
    status: 400,
  });
  await expect(write(save)).rejects.toMatchObject({ status: 409 });
  request.mockClear();
  const r = await write(purge);
  expect(r.last).toMatchObject({ ok: true, accepted: 504 });
  expect(new Set(retiredUrls).size).toBe(504);
  expect(retiredUrls.every((u) => u.startsWith('https://updates.ternopildew.com/'))).toBe(true);
  expect(
    request.mock.calls.flatMap(([, i]) => {
      const body = JSON.parse(String(i.body));
      expect(Object.keys(body)).toEqual(['files']);
      expect(body.files.length).toBeLessThanOrEqual(100);
      return body.files;
    }),
  ).toEqual(retiredUrls);
  request
    .mockResolvedValueOnce(Response.json({ success: true, result: { id: zone } }))
    .mockRejectedValueOnce(Error(token));
  const failed = await write({ ...purge, revision: r.revision });
  expect(failed.last).toMatchObject({ ok: false, accepted: 100 });
  const removed = await write({ action: 'remove', revision: failed.revision });
  expect(removed.configured).toBe(false);
  expect(JSON.stringify(await db.auditLog.findMany({ where: { propertyId: p } }))).not.toContain(
    token,
  );
});
