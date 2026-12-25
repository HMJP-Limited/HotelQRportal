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
    await expect(changeGeneration(svc,p,actor,request)).rejects.toThrow('compliance hold');
    expect(call).not.toHaveBeenCalled();
    await db.$executeRaw`INSERT INTO ps_compliance(property_id,released) VALUES(${p},true)`;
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

it('reviews a verified transfer to a hotel-issued DVA before import without funding an order or claiming another hotel’s credit', async () => {
  const db = new PrismaClient();
  const p = randomUUID(),
    other = randomUUID(),
    customer_code = 'CUS_' + randomUUID().replaceAll('-', '');
  const svc = new CollectionsService(db, {} as never, new ConfigService());
  const number = '9' + String(Math.floor(100000000 + 899999999 * Math.random()));
  const payment = {
    id: randomUUID(),
    reference: randomUUID(),
    amount: 1500000,
    currency: 'NGN' as const,
    status: 'success' as const,
    channel: 'dedicated_nuban',
    paid_at: '',
    customer: { customer_code },
    authorization: { receiver_bank_account_number: number },
  };
  try {
    for (const id of [p, other])
      await db.property.create({
        data: { id, name: 'Pre-import test', baseCurrency: 'NGN', timeZone: 'Africa/Lagos' },
      });
    await db.$executeRaw`insert into ps_pool_profiles(property_id,first_name,last_name,domain,phone) values(${p},'Example','Hotel','example.invalid','08000000000')`;
    const reference = String(Math.floor(Math.random() * 900000000000) + 100000000000);
    await db.$executeRaw`insert into ps_pool_issues(property_id,reference,state,customer,provider_id,last_four,created) values(${p},${reference},'verified',${customer_code},${randomUUID()},${number.slice(-4)},now()-interval '2 minutes')`;
    payment.paid_at = new Date(Date.now() - 30000).toISOString();
    await svc.receive(other, payment);
    await svc.receive(p, {
      ...payment,
      authorization: {
        receiver_bank_account_number: number.slice(0, 9) + (number.endsWith('7') ? '8' : '7'),
      },
    });
    expect(await db.collectionCredit.count({ where: { ref: payment.reference } })).toBe(0);
    await svc.receive(p, payment);
    await svc.receive(p, payment);
    const rows = await db.collectionCredit.findMany({ where: { ref: payment.reference } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      propertyId: p,
      state: 'review',
      reason: 'Transfer before DVA import · ' + reference,
      orderId: null,
      allocationId: null,
      accountId: null,
      amount: payment.amount,
    });
    expect(await db.payment.count({ where: { providerRef: payment.reference } })).toBe(0);
    expect(await db.collectionAccount.count({ where: { propertyId: p } })).toBe(0);
    // A delayed webhook after import must not fund or quarantine the newly imported account.
    const account = await db.collectionAccount.create({
      data: {
        propertyId: p,
        providerId: randomUUID(),
        number,
        customer: customer_code,
        bank: 'Test Bank',
        name: 'Test Hotel',
        status: 'active',
      },
    });
    const delayed = { ...payment, reference: randomUUID(), id: randomUUID() };
    await svc.receive(p, delayed);
    expect(
      await db.collectionCredit.findUniqueOrThrow({ where: { ref: delayed.reference } }),
    ).toMatchObject({ state: 'review', accountId: null, orderId: null });
    expect(
      await db.collectionAccount.findUniqueOrThrow({ where: { id: account.id } }),
    ).toMatchObject({ status: 'active' });
  } finally {
    await db.collectionCredit.deleteMany({ where: { propertyId: { in: [p, other] } } });
    await db.collectionAccount.deleteMany({ where: { propertyId: p } });
    await db.$executeRaw`delete from ps_pool_issues where property_id=${p}`;
    await db.$executeRaw`delete from ps_pool_profiles where property_id=${p}`;
    await db.property.deleteMany({ where: { id: { in: [p, other] } } });
    await db.$disconnect();
  }
});
