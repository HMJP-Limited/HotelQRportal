import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, expect, it, vi } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { CollectionsService } from './collections.service.js';
import { policyOf } from './collections-policy.js';
import { schema } from './distribution.js';
import { register, payout, sync, checkTransfer, verifyPool } from './distribution-provider.js';
import { distributionReport } from './distribution.controller.js';
import { reserve, post, manual, splitCode, poolSignature } from './distribution-ledger.js';
const db = new TenantPrismaClient();
const p = randomUUID(),
  outletId = randomUUID(),
  session = randomUUID(),
  code = 'ACCT_' + randomUUID().replaceAll('-', '');
const account_number = '0134567890',
  bank = '055',
  recipient = 'RCP_example';
const service = new CollectionsService(
  db,
  { credentials: async () => ({ secretKey: 'sk_test_fake' }) } as never,
  new ConfigService(),
);
const profile = schema.parse({
  enabled: true,
  members: [{ id: 'it', name: 'Development', bank: code, kind: 'partner' }],
  profiles: [
    {
      id: 'hotel',
      name: 'Hotel',
      route: 'hybrid',
      rules: [
        { id: 'commission', name: 'IT', kind: 'percentage', above: 1000000, value: 200, to: 'it' },
      ],
    },
  ],
  mappings: [{ outlet: '*', profile: 'hotel' }],
});
const cfg = policyOf({
  enabled: true,
  rules: [{ surface: 'guest', outlet: '*', methods: ['transfer', 'ussd'] }],
});
const order = () =>
  db.order.create({
    data: {
      propertyId: p,
      outletId,
      guestSessionId: session,
      number: randomUUID(),
      currency: 'NGN',
      status: 'cart_pending',
      paymentMethod: 'card',
      directChannel: 'transfer',
      totalMinor: 2400000,
      subtotalMinor: 2400000,
      serviceChargeMinor: 0,
      taxMinor: 0,
    },
  });
const merchant = {
  account_number,
  active: true,
  settlement_bank: 'Demo Bank',
  is_verified: true,
  id: 31,
  subaccount_code: code,
};
const transfer = {
  recipient_code: recipient,
  active: true,
  details: { bank_code: bank, account_number },
};
let sent = 0,
  transferRef = '',
  status = 'success',
  reference = '',
  amount = 48000,
  settlementRef = '',
  fail = false;
const fetcher = async (url: string, input: RequestInit) => {
  const path = url.split('.co/')[1]!,
    body = JSON.parse(String(input.body || '{}'));
  const ok = (data: unknown) => Response.json({ status: true, data });
  if (path.startsWith('transaction/verify/fee-'))
    return ok({
      reference: path.split('/')[2],
      id: 'tx-fee',
      amount: 2400000,
      currency: 'NGN',
      status: 'success',
      channel: 'bank_transfer',
      paid_at: new Date().toISOString(),
      fees: 12000,
    });
  if (path === 'subaccount/' + code) return ok(merchant);
  if (path.startsWith('bank/resolve')) return ok({ account_name: 'QA IT', account_number });
  if (path.startsWith('bank?')) return ok([{ code: bank, name: 'Demo Bank' }]);
  if (path.startsWith('transferrecipient')) return ok(transfer);
  if (path === 'transfer') {
    sent++;
    transferRef = body.reference;
    amount = body.amount;
    if (fail) throw Error('timeout after submission');
    return ok({ status: 'pending' });
  }
  if (path.startsWith('transfer/verify/'))
    return ok({ amount, reference: transferRef, currency: 'NGN', status, recipient: transfer });
  if (path === 'split') {
    expect(body.subaccounts).toEqual([{ subaccount: code, share: 48000 }]);
    return ok({ split_code: 'SPL_demo', active: true });
  }
  if (path === 'charge') {
    expect(body.split_code).toBe('SPL_demo');
    return ok({ reference: body.reference, ussd_code: '*737*1#' });
  }
  if (path.startsWith('settlement?'))
    return ok([{ id: 4, status: 'success', currency: 'NGN', effective_amount: 48000 }]);
  if (path.startsWith('settlement/4/'))
    return ok([{ reference: settlementRef, status: 'success', currency: 'NGN' }]);
  if (path.startsWith('dedicated_account/'))
    return ok({
      active: true,
      assigned: true,
      account_number,
      split_config: { split_code: 'SPL_demo' },
    });
  if (path.startsWith('split?')) return ok([{ split_code: 'SPL_demo', id: 3 }]);
  if (path === 'split/3')
    return ok({
      split_code: 'SPL_demo',
      type: 'percentage',
      currency: 'NGN',
      active: true,
      bearer_type: 'account',
      subaccounts: [{ subaccount: merchant, share: 2 }],
    });
  throw Error('Unexpected call ' + path);
};
afterAll(async () => {
  vi.unstubAllGlobals();
  const where = { propertyId: p };
  await db.$executeRaw`delete from ps_lines where ref in(select ref from ps_plans where property_id=${p})`;
  await db.$executeRaw`delete from ps_plans where property_id=${p}`;
  await db.$executeRaw`delete from ps_banks where property_id=${p}`;
  await db.$executeRaw`delete from ps_policies where property_id=${p}`;
  await db.$executeRaw`delete from ps_bindings where property_id=${p}`;
  await db.$executeRaw`delete from ps_events where property_id=${p}`;
  await db.collectionCredit.deleteMany({ where });
  await db.collectionAllocation.deleteMany({ where });
  await db.collectionAccount.deleteMany({ where });
  await db.payment.deleteMany({ where: { order: where } });
  await db.orderEvent.deleteMany({ where: { order: where } });
  await db.order.deleteMany({ where });
  await db.guestSession.deleteMany({ where: { id: session } });
  await db.outlet.deleteMany({ where });
  await db.property.deleteMany({ where: { id: p } });
  await db.$disconnect();
});
it('verifies a destination, reserves a central pool payment, captures exactly once and distributes once under concurrent approvals', async () => {
  vi.stubGlobal('fetch', fetcher);
  await db.property.create({
    data: {
      id: p,
      name: 'Split QA',
      timeZone: 'Africa/Lagos',
      baseCurrency: 'NGN',
      collectionPolicy: cfg,
    },
  });
  await db.$executeRaw`INSERT INTO ps_compliance(property_id,released) VALUES(${p},true)`;
  await db.outlet.create({
    data: {
      id: outletId,
      propertyId: p,
      nameI18n: { en: 'Bar' },
      type: 'restaurant',
      daypartConfig: [],
    },
  });
  await db.guestSession.create({
    data: {
      id: session,
      outletId,
      qrToken: session,
      signedTokenHash: session,
      deviceLanguage: 'en',
    },
  });
  const gw = await service.gateway(p);
  await register(db, gw, p, 'maker', bank, code);
  await db.$executeRaw`insert into ps_policies(property_id,version,author,status,config) values(${p},1,'maker','active',${JSON.stringify(profile)}::jsonb)`;
  const o = await order();
  const number = '7' + String(Math.random()).slice(2, 11);
  await db.collectionAccount.create({
    data: {
      propertyId: p,
      number,
      name: 'QA',
      providerId: randomUUID(),
      bank: 'Demo Bank',
      customer: 'CUS_fake',
    },
  });
  const a = await service.start(
    p,
    o.id,
    'guest',
    { channel: 'transfer' },
    { session, outlet: outletId },
  );
  reference = a.ref;
  const credit = {
    reference: randomUUID(),
    id: randomUUID(),
    status: 'success' as const,
    currency: 'NGN' as const,
    channel: 'dedicated_nuban',
    amount: o.totalMinor,
    fees: 12000,
    paid_at: new Date().toISOString(),
    customer: { customer_code: 'CUS_fake' },
    authorization: { receiver_bank_account_number: number },
  };
  await service.receive(p, credit);
  await service.receive(p, credit);
  expect(
    await db.$queryRaw`select amount,state from ps_lines where ref=${reference} order by amount`,
  ).toEqual([
    { amount: 48000, state: 'due' },
    { amount: 2340000, state: 'internal' },
  ]);
  await db.$executeRaw`update ps_lines set maker='maker',state='requested' where ref=${reference} and recipient='it'`;
  const send = (actor: string) => payout(db, gw, p, actor, reference, 'it', 'Release approved');
  await expect(send('maker')).rejects.toThrow('independent');
  const results = await Promise.allSettled([send('reviewer'), send('reviewer')]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(sent).toBe(1);
  const report = await distributionReport(
    db,
    p,
    [outletId],
    new Date(0),
    new Date(Date.now() + 2000),
  );
  expect(report.find((r) => r.recipient === 'Development')).toMatchObject({
    net: 48000,
    state: 'paid',
  });
  expect(await distributionReport(db, p, [], new Date(0), new Date())).toEqual([]);
  status = 'reversed';
  await checkTransfer(db, gw, p, transferRef);
  expect(
    await db.$queryRaw`select state from ps_lines where ref=${reference} and recipient='it'`,
  ).toEqual([{ state: 'failed' }]);
});
it('submits the split before charging, links exact settlement and keeps manual payments internal', async () => {
  const gw = await service.gateway(p),
    o = await order(),
    ref = randomUUID();
  await db.$transaction((tx) => reserve(tx, p, o.id, ref, o.totalMinor, 'ussd', 'guest'));
  const split = await splitCode(db, p, ref, gw);
  await gw.open(
    { channel: 'ussd', email: 'qa@example.invalid' },
    ref,
    o.totalMinor,
    new Date(),
    async () => {},
    split,
  );
  settlementRef = randomUUID();
  const payment = await db.payment.create({
    data: {
      idempotencyKey: ref,
      orderId: o.id,
      provider: 'paystack',
      providerRef: settlementRef,
      amountMinor: o.totalMinor,
      status: 'captured',
      method: 'ussd',
    },
  });
  await db.$transaction((tx) => post(tx, p, ref, payment.id, 12000, new Date()));
  await sync(db, p, gw);
  expect(
    await db.$queryRaw`select state from ps_lines where ref=${ref} and recipient='it'`,
  ).toEqual([{ state: 'settled' }]);
  await db.$transaction((tx) => manual(tx, p, o.id, ref, o.totalMinor, 'desktop', null));
  expect(
    await db.$queryRaw`select distinct state from ps_lines where ref=${'ledger-' + ref}`,
  ).toEqual([{ state: 'internal' }]);
});
it('never resubmits an uncertain transfer and reconciles by its original reference', async () => {
  const gw = await service.gateway(p),
    o = await order(),
    ref = randomUUID();
  await db.$transaction((tx) => reserve(tx, p, o.id, ref, o.totalMinor, 'pool', 'staff'));
  const payment = await db.payment.create({
    data: {
      idempotencyKey: ref,
      orderId: o.id,
      provider: 'paystack',
      providerRef: ref,
      amountMinor: o.totalMinor,
      status: 'captured',
      method: 'bank_transfer',
    },
  });
  await db.$transaction((tx) => post(tx, p, ref, payment.id, 12000, new Date()));
  await db.$executeRaw`update ps_lines set maker='maker',state='requested' where ref=${ref} and recipient='it'`;
  fail = true;
  status = 'success';
  const send = () => payout(db, gw, p, 'reviewer', ref, 'it', 'Approve');
  await expect(send()).rejects.toThrow('Reconcile');
  await expect(send()).rejects.toThrow('independent');
  await sync(db, p, gw);
  expect(sent).toBe(2);
  expect(
    await db.$queryRaw`select state from ps_lines where ref=${ref} and recipient='it'`,
  ).toEqual([{ state: 'paid' }]);
});
it('holds unpriced credits and posts exactly once when provider fees become available', async () => {
  const o = await order(),
    ref = randomUUID(),
    gw = await service.gateway(p);
  await db.$transaction((tx) => reserve(tx, p, o.id, ref, o.totalMinor, 'pool', 'staff'));
  const payment = await db.payment.create({
    data: {
      idempotencyKey: ref,
      orderId: o.id,
      provider: 'paystack',
      providerRef: 'fee-' + ref,
      providerTransactionId: 'tx-fee',
      paidAt: new Date(),
      amountMinor: o.totalMinor,
      status: 'captured',
      method: 'bank_transfer',
    },
  });
  await db.$transaction((tx) => post(tx, p, ref, payment.id, null, new Date()));
  expect(await db.$queryRaw`select state from ps_lines where ref=${ref}`).toEqual([]);
  await Promise.all([sync(db, p, gw), sync(db, p, gw)]);
  expect(
    await db.$queryRaw`select amount,state from ps_lines where ref=${ref} order by amount`,
  ).toEqual([
    { amount: 48000, state: 'due' },
    { amount: 2340000, state: 'internal' },
  ]);
});
it('isolates dedicated bindings and never lends them back to general pool', async () => {
  const gw = await service.gateway(p),
    o = await order();
  const account = await db.collectionAccount.create({
    data: {
      propertyId: p,
      providerId: randomUUID(),
      name: 'QA',
      bank: 'Demo Bank',
      number: account_number,
      customer: 'CUS_fixed',
    },
  });
  const c = structuredClone(profile);
  c.profiles[0]!.pool = 'dedicated';
  c.profiles[0]!.exclude = [];
  c.profiles[0]!.rules[0]!.above = 0;
  c.pools = [{ account: account.id, profile: 'hotel', code: 'SPL_demo' }];
  await verifyPool(db, gw, p, c);
  await db.$executeRaw`insert into ps_bindings values(${p},${account.id},${poolSignature(c, 'hotel')},'SPL_demo',now())`;
  const start = () =>
    service.start(p, o.id, 'guest', { channel: 'transfer' }, { session, outlet: outletId });
  await expect(start()).rejects.toThrow('No safe account');
  await db.$executeRaw`update ps_policies set config=${JSON.stringify(c)}::jsonb where property_id=${p}`;
  expect((await start()).details).toMatchObject({ accountNumber: account_number });
});
