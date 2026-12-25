import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { it, expect, vi } from 'vitest';
import { changeGeneration, generationAction, generationStatus } from './pool-generation.js';
import { CollectionGateway } from './collection-gateway.js';
import { recordPoolCalls } from './pool-exchanges.js';
import { CollectionAdmin } from './collections.controller.js';
import { CollectionsService } from './collections.service.js';

it('protects generation, reserves one reference on concurrent submits and verifies the provider name without enabling collections', async () => {
  const db = new PrismaClient(),
    p = randomUUID(),
    actor = randomUUID();
  const svc = new CollectionsService(db, {} as never, new ConfigService());
  const admin = new CollectionAdmin(db, svc, { verifyStepUp: () => false } as never);
  const phone = { type: 'phone' as const, phone: '08000000000', revision: 1 };
  const request = { type: 'generate' as const, provider: 'titan-paystack' as const, revision: 2 };
  const cust = 'CUS_' + randomUUID().replaceAll('-', '');
  let customer: Record<string, unknown> = {};
  const id = String(Date.now());
  const call = vi.fn(async (path: string, body?: Record<string, unknown>) => {
    if (path === 'customer') {
      customer = { ...body, customer_code: cust, identified: false };
      return customer;
    }
    if (path === 'customer/' + cust) return customer;
    if (path === 'dedicated_account' || path === 'dedicated_account/' + id)
      return {
        id,
        account_number: '0000000001',
        account_name: 'BANK RETURNED NAME',
        customer: { customer_code: cust },
        bank: { name: 'Test Bank' },
        active: true,
        assigned: true,
      };
    throw Error('unexpected call');
  });
  vi.spyOn(svc, 'gateway').mockResolvedValue({ call } as never);
  try {
    await db.property.create({
      data: { id: p, name: 'QA only', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
    });
    await db.$executeRaw`INSERT INTO ps_pool_profiles(property_id,first_name,last_name,domain,phone) VALUES (${p},'Example','Hotel','example.invalid','08000000001')`;
    expect(() => admin.generate(p, undefined, { id: actor } as never, phone)).toThrow(
      expect.objectContaining({ status: 403 }),
    );
    expect(generationAction.safeParse({ ...phone, phone: '123' }).success).toBe(false);
    await changeGeneration(svc, p, actor, phone);
    await expect(changeGeneration(svc, p, actor, phone)).rejects.toThrow('Refresh');
    await expect(changeGeneration(svc, p, actor, request)).rejects.toThrow('activation checks');
    expect(call).not.toHaveBeenCalled();
    await db.$executeRaw`INSERT INTO ps_diagnostics(property_id,checked,result,revision) VALUES(${p},now(),'{"environment":"Live","providers":["titan-paystack"],"missing":[],"endpoint":true}'::jsonb,0)`;
    await db.$executeRaw`INSERT INTO ps_inbox(property_id,id,received,payload,kind,state) VALUES(${p},${randomUUID()},now(),'{}'::jsonb,'ping','done')`;
    const results = await Promise.allSettled([
      changeGeneration(svc, p, actor, request),
      changeGeneration(svc, p, actor, request),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(call.mock.calls.map(([path]) => path)).toEqual([
      'customer',
      'dedicated_account',
      'dedicated_account/' + id,
      'customer/' + cust,
    ]);
    const [issue] = await db.$queryRaw<
      { reference: string }[]
    >`SELECT * FROM ps_pool_issues WHERE property_id=${p}`;
    expect(issue.reference).toMatch(/^[1-9]\d{7}$/);
    expect(customer).toMatchObject({
      first_name: 'PAY',
      last_name: issue.reference,
      phone: phone.phone,
      email: issue.reference + '@example.invalid',
      metadata: { reference: issue.reference },
    });
    expect(await generationStatus(db, p)).toMatchObject({
      profile: { revision: 3 },
      issues: [
        {
          state: 'verified',
          account_name: 'BANK RETURNED NAME',
          identified: false,
          imported: null,
        },
      ],
    });
    expect(await db.collectionAccount.count({ where: { propertyId: p } })).toEqual(0);
    expect((await db.property.findUniqueOrThrow({ where: { id: p } })).collectionPolicy).toBeNull();
    expect(generationAction.safeParse({ ...phone, digits: 11 }).success).toBe(false);
    const getCalls = { type: 'exchanges' as const, reference: issue.reference };
    expect(() => admin.generate(p, undefined, { id: actor } as never, getCalls)).toThrow(
      expect.objectContaining({ status: 403 }),
    );
    const trace = await changeGeneration(svc, p, actor, getCalls);
    expect(trace).toMatchObject({
      exchanges: expect.arrayContaining([
        expect.objectContaining({
          method: 'POST',
          path: 'customer',
          request: expect.objectContaining({ first_name: 'PAY', last_name: issue.reference }),
        }),
      ]),
    });
    call.mockRejectedValueOnce(new Error('timeout'));
    await expect(changeGeneration(svc, p, actor, { ...request, revision: 3 })).rejects.toThrow(
      'not imported',
    );
    expect(await generationStatus(db, p)).toMatchObject({
      issues: [{ state: 'review' }, { state: 'verified' }],
    });
    let rev = 4;
    for (const digits of [4, 5, 6, 7, 8, 9, 10, 12]) {
      await changeGeneration(svc, p, actor, { ...phone, digits, revision: rev++ });
      const profile = await generationStatus(db, p);
      expect(profile.profile?.digits).toBe(digits);
      call.mockImplementationOnce(async (_, body) => {
        customer = { ...body, customer_code: 'CUS_' + randomUUID().replaceAll('-', '') };
        return customer;
      });
      call.mockRejectedValueOnce(new Error('bank unavailable'));
      await expect(
        changeGeneration(svc, p, actor, { ...request, revision: rev++ }),
      ).rejects.toThrow('not imported');
      expect(String(customer.last_name)).toHaveLength(digits);
      expect(customer.email).toBe(customer.last_name + '@example.invalid');
    }
    const gw = new CollectionGateway({ secretKey: 'sk_test_local' });
    const last = String(customer.last_name);
    await db.$executeRaw`update ps_pool_issues set state='creating' where reference=${last} and property_id=${p}`;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            {
              status: false,
              message: 'Invalid field',
              data: {
                account_number: '1234567890',
                bvn: 'private',
                authorization: 'private',
                secret: 'private',
              },
            },
            { status: 422 },
          ),
        ),
    );
    await expect(
      recordPoolCalls(db, p, last, gw)('customer', { first_name: 'PAY' }),
    ).rejects.toThrow();
    const json = JSON.stringify(
      await changeGeneration(svc, p, actor, { ...getCalls, reference: last }),
    );
    expect(json).toContain('422');
    expect(json).toContain('Invalid field');
    expect(json).toContain('******7890');
    expect(json).not.toMatch(/private|1234567890|sk_test_local/);
  } finally {
    vi.unstubAllGlobals();
    await db.$executeRaw`DELETE FROM ps_pool_issues WHERE property_id=${p}`;
    await db.$executeRaw`DELETE FROM ps_pool_profiles WHERE property_id=${p}`;
    await db.$executeRaw`DELETE FROM ps_inbox WHERE property_id=${p}`;
    await db.$executeRaw`DELETE FROM ps_diagnostics WHERE property_id=${p}`;
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
