import { createHmac, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { it, expect, afterEach, vi } from 'vitest';
import { ReportCrypto } from '../reports/report-storage.js';
import { CollectionsService } from './collections.service.js';
import { gate, requireRelease } from './paystack-compliance.js';
import { lab, testCallback } from './paystack-lab.js';
import { inventoryAction } from './paystack-inventory.js';
import { PaystackLab } from './paystack-lab.controller.js';

const p = randomUUID(),
  actor = randomUUID(),
  db = new PrismaClient(),
  config = new ConfigService();
const crypto = new ReportCrypto(config);
const fake = 'sk_test_' + randomUUID();
const service = new CollectionsService(
  db,
  { credentials: async () => ({ secretKey: 'sk_live_' + randomUUID() }) } as never,
  config,
);
const read = () => new PaystackLab(db, service, {} as never, config).summary(p);
const setup = () =>
  db.property.create({
    data: { id: p, name: 'Lab QA', baseCurrency: 'NGN', timeZone: 'Africa/Lagos' },
  });
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.collectionAccount.deleteMany({ where: { propertyId: p } });
  await db.property.deleteMany({ where: { id: p } });
});
it('holds live provisioning by default and can safely reapply the hold without enabling anything', async () => {
  await setup();
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await expect(service.provision(p, actor, 'CUS_fake')).rejects.toThrow('compliance hold');
  expect(fetcher).not.toHaveBeenCalled();
  const input = {
    type: 'gate' as const,
    revision: 0,
    command: 'release' as const,
    confirmation: 'RELEASE',
    checks: { business: true, reuse: true, naming: true, reconciliation: true },
    evidence: 'QA approval',
  };
  await expect(gate(db, p, actor, { ...input, confirmation: '' })).rejects.toThrow('RELEASE');
  await gate(db, p, actor, input);
  await requireRelease(db, p);
  await db.property.update({
    where: { id: p },
    data: { collectionPolicy: { enabled: true, autoExpand: true, wallets: true } },
  });
  await gate(db, p, actor, { ...input, command: 'hold' });
  await expect(requireRelease(db, p, true)).rejects.toThrow('compliance hold');
  expect(
    (await db.property.findUniqueOrThrow({ where: { id: p } })).collectionPolicy,
  ).toMatchObject({ enabled: false, wallets: false, autoExpand: false });
  await expect(gate(db, p, actor, input)).rejects.toThrow('Refresh');
});

it('verifies a signed Test Bank transfer independently, deduplicates and never credits live funds', async () => {
  await setup();
  const account = {
    id: 303,
    account_number: '0000000022',
    account_name: 'SANDBOX',
    bank: { slug: 'test-bank', name: 'Test Bank' },
    assigned: true,
    active: true,
    customer: { customer_code: 'CUS_sandbox' },
  };
  const charge = {
    id: 901,
    domain: 'test',
    amount: 1200000,
    channel: 'dedicated_nuban',
    status: 'success',
    currency: 'NGN',
    reference: randomUUID(),
    paid_at: new Date().toISOString(),
    authorization: { receiver_bank_account_number: account.account_number },
    customer: account.customer,
  };
  const fetcher = vi.fn(async (url: string, opts: RequestInit) => {
    expect((opts.headers as Record<string, string>).Authorization).toBe('Bearer ' + fake);
    if (url.endsWith('dedicated_account'))
      expect(JSON.parse(String(opts.body)).preferred_bank).toBe('test-bank');
    return Response.json({
      status: true,
      data: url.endsWith('customer')
        ? account.customer
        : url.endsWith('dedicated_account')
          ? account
          : charge,
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const run = (input: Parameters<typeof lab>[4]) => lab(db, p, actor, crypto, input);
  await run({ type: 'testKeys', secretKey: fake, revision: 0 });
  const batch = { type: 'testPool' as const, amount: 1200000, count: 1, request: randomUUID() };
  await run(batch);
  await run(batch);
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mockResolvedValueOnce(
    Response.json({ status: true, data: [{ provider_slug: 'test-bank' }] }),
  );
  expect((await run({ type: 'testConnection' })).message).toContain('Test Bank is available');
  const raw = Buffer.from(
    JSON.stringify({ event: 'charge.success', data: { ...charge, amount: 1 } }),
  );
  const sig = createHmac('sha512', fake).update(raw).digest('hex');
  await expect(testCallback(db, p, crypto, raw, undefined, 'bad')).rejects.toThrow('signature');
  await testCallback(db, p, crypto, raw, undefined, sig);
  await run({ type: 'replay', source: 'sandbox', ref: charge.reference });
  await run({ type: 'verifyTest', ref: charge.reference });
  const view = await read();
  expect(view.events).toMatchObject([{ amount: charge.amount, result: 'Matched', deliveries: 3 }]);
  expect(JSON.stringify(view)).not.toContain(fake);
  charge.domain = 'live';
  await expect(testCallback(db, p, crypto, raw, undefined, sig)).rejects.toThrow('test transfer');
  await run({ type: 'removeKeys', revision: 1 });
  await expect(testCallback(db, p, crypto, raw, undefined, sig)).rejects.toThrow('test secret');
  expect(await db.collectionCredit.count({ where: { propertyId: p } })).toBe(0);
  expect(await db.collectionAccount.count({ where: { propertyId: p } })).toBe(0);
});

it('syncs without importing, verifies names and retires only reviewed suspended accounts, preserving replacement history', async () => {
  await setup();
  const rows = [1, 2, 3].map((i) => ({
    id: String(Date.now() + i),
    account_name: 'TEST HOTEL ' + i,
    bank: { name: 'Bank' },
    account_number: '0' + String(Math.floor(100000000 + Math.random() * 899999999)),
    customer: { customer_code: 'CUS_' + i, email: '1234567' + i + '@example.com' },
    assigned: true,
    active: true,
  }));
  let deletes = 0;
  vi.stubGlobal('fetch', async (url: string, opts: RequestInit) => {
    const a = rows.find((x) => url.endsWith('/' + x.id));
    if (opts.method === 'DELETE' && a) {
      deletes++;
      a.assigned = false;
      if (deletes === 2) throw Error('timeout');
    }
    return Response.json({ status: true, data: a ?? rows });
  });
  const act = (input: Parameters<typeof inventoryAction>[3]) =>
    inventoryAction(service, p, actor, input);
  await act({ type: 'sync' });
  expect((await read()).inventory).toHaveLength(3);
  expect(await db.collectionAccount.count({ where: { propertyId: p } })).toBe(0);
  const note = 'Checked manually at bank';
  for (const a of rows) {
    await expect(service.importAccount(p, actor, a.id)).rejects.toThrow('verify');
    await expect(act({ type: 'confirmName', id: a.id, name: 'incorrect', note })).rejects.toThrow(
      'Beneficiary',
    );
    await act({ type: 'confirmName', id: a.id, name: a.account_name, note });
    await service.importAccount(p, actor, a.id);
  }
  const ids = rows.slice(0, 2).map((a) => a.id);
  const retire = () => act({ type: 'retire', ids, note, confirmation: 'RETIRE' });
  await expect(retire()).rejects.toThrow('Suspend');
  expect(deletes).toBe(0);
  await db.collectionAccount.updateMany({
    where: { propertyId: p, providerId: { in: ids } },
    data: { status: 'suspended' },
  });
  await retire();
  expect(deletes).toBe(2);
  expect((await read()).inventory).toMatchObject([
    { retirement: 'retired' },
    { retirement: 'uncertain' },
    {},
  ]);
  await act({ type: 'sync' });
  await act({ type: 'replace', id: ids[0], replacement: rows[2].id, note });
  expect((await read()).inventory).toMatchObject([
    { replacement: rows[2].id },
    { status: 'retired' },
    {},
  ]);
  await expect(
    db.collectionAccount.updateMany({
      where: { propertyId: p, providerId: ids[0] },
      data: { status: 'active' },
    }),
  ).rejects.toThrow();
  expect(await db.collectionAccount.count({ where: { propertyId: p } })).toBe(3);
});
