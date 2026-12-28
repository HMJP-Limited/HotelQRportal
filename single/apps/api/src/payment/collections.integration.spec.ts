import { randomUUID, createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, it, expect, vi } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { CollectionsService } from './collections.service.js';
import { CollectionEvents, GuestCollections, StaffCollections } from './collections.controller.js';
import { policyOf, lookupCode, slipBarcode, available } from './collections-policy.js';
import { checkSignature } from './collection-gateway.js';

const db = new TenantPrismaClient();
const propertyId = randomUUID(),
  outletId = randomUUID(),
  session = randomUUID();
const keys = { secretKey: 'sk_test_fake' };
const service = new CollectionsService(
  db,
  { credentials: async () => keys } as never,
  new ConfigService(),
);
const controller = new GuestCollections(service),
  events = new CollectionEvents(service, {} as never);
const s = {
  id: session,
  propertyId,
  outletId,
  deviceLanguage: 'en',
  displayCurrency: null,
  roomId: null,
  tableId: null,
};
const policy = policyOf({
  enabled: true,
  rules: [
    { surface: 'guest', outlet: '*', methods: ['transfer', 'ussd'] },
    { surface: 'staff', outlet: '*', methods: ['terminal'] },
  ],
});
const accountNumber = '9' + Math.floor(100000000 + Math.random() * 899999999);
const acct = randomUUID();
const active = () =>
  db.collectionAccount.update({
    where: { id: acct },
    data: { status: 'active', availableAt: new Date(0) },
  });
const create = (amount = 1500000, channel = 'transfer') =>
  db.order.create({
    data: {
      propertyId,
      outletId,
      guestSessionId: session,
      number: randomUUID(),
      status: 'cart_pending',
      subtotalMinor: amount,
      totalMinor: amount,
      serviceChargeMinor: 0,
      taxMinor: 0,
      currency: 'NGN',
      paymentMethod: 'card',
      directChannel: channel,
    },
  });
const makeCredit = (amount: number, ref = randomUUID() as string) => ({
  amount,
  id: randomUUID(),
  channel: 'dedicated_nuban',
  currency: 'NGN' as const,
  status: 'success' as const,
  reference: ref,
  paid_at: new Date().toISOString(),
  customer: { customer_code: 'CUS_qa' },
  authorization: { receiver_bank_account_number: accountNumber, narration: '' },
});
beforeAll(async () => {
  await db.property.create({
    data: {
      id: propertyId,
      name: 'Collections test',
      timeZone: 'Africa/Lagos',
      baseCurrency: 'NGN',
      collectionPolicy: policy,
    },
  });
  await db.$executeRaw`INSERT INTO ps_compliance(property_id,released) VALUES(${propertyId},true)`;
  await db.outlet.create({
    data: {
      id: outletId,
      propertyId,
      nameI18n: { en: 'QA' },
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
  await db.collectionAccount.create({
    data: {
      id: acct,
      providerId: acct,
      number: accountNumber,
      name: 'Hotel QA',
      bank: 'Test bank',
      customer: 'CUS_qa',
      propertyId,
    },
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$executeRaw`delete from ps_delivery where property_id=${propertyId}`;
  const where = { propertyId };
  await db.settlementLine.deleteMany({ where: { outletId } });
  await db.walletPosting.deleteMany({ where });
  await db.collectionCredit.deleteMany({ where });
  await db.collectionAllocation.deleteMany({ where });
  await db.collectionAccount.deleteMany({ where });
  await db.payment.deleteMany({ where: { order: where } });
  await db.orderEvent.deleteMany({ where: { order: where } });
  await db.order.deleteMany({ where });
  await db.guestSession.delete({ where: { id: session } });
  await db.outlet.delete({ where: { id: outletId } });
  await db.property.delete({ where: { id: propertyId } });
  await db.$disconnect();
});
it('defaults to pool with collections off and respects channel rules', () => {
  expect(policyOf(null)).toMatchObject({
    mode: 'pool',
    enabled: false,
    paid: 15,
    unpaid: 720,
    same: 1440,
  });
  expect(
    available({ collectionPolicy: policy, checkoutMethods: ['manual_pos'] }, outletId, 'guest'),
  ).toEqual(['transfer', 'ussd']);
});
it('verifies signed webhooks, including skew and downgrade protection', () => {
  const raw = Buffer.from('{}'),
    t = Math.floor(Date.now() / 1000),
    webhookSecret = 'whsec_test',
    sig =
      't=' +
      t +
      ',v1=whk_test:' +
      createHmac('sha512', webhookSecret)
        .update(t + '.')
        .update(raw)
        .digest('hex');
  checkSignature(raw, sig, undefined, { webhookSecret });
  expect(() => checkSignature(raw, sig, undefined, { webhookSecret }, (t + 301) * 1000)).toThrow();
  expect(() =>
    checkSignature(raw, '', createHmac('sha512', keys.secretKey).update(raw).digest('hex'), {
      ...keys,
      webhookSecret,
    }),
  ).toThrow();
});
it('allocates once, declines wrong amounts, verifies payment, survives retries and enforces cooldown', async () => {
  const o = await create();
  const start = () =>
    runWithTenantScope([propertyId], () => controller.start(s, o.id, { channel: 'transfer' }));
  const a = await start();
  expect(await start()).toEqual(a);
  expect(await db.collectionAllocation.count({ where: { orderId: o.id } })).toBe(1);
  await expect(
    controller.start({ ...s, id: randomUUID() }, o.id, { channel: 'transfer' }),
  ).rejects.toThrow();
  const other = await create();
  await expect(controller.start(s, other.id, { channel: 'transfer' })).rejects.toThrow(
    'No safe account',
  );
  const credit = makeCredit(o.totalMinor);
  const approval = {
    amount: o.totalMinor,
    receiver_account_number: accountNumber,
    recipient_account_type: 'dedicated_nuban',
    sent_at: credit.paid_at,
    provider: 'titan-paystack',
  };
  expect(await events.approval(propertyId, approval)).toEqual({ decision: 'ACCEPT' });
  expect(await events.approval(propertyId, { ...approval, amount: 5 })).toEqual({
    decision: 'REJECT',
  });
  const body = { event: 'charge.success', data: { reference: credit.reference } },
    rawBody = Buffer.from(JSON.stringify(body));
  const sig = createHmac('sha512', keys.secretKey).update(rawBody).digest('hex');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ status: true, data: credit })),
  );
  const webhook = () => events.webhook(propertyId, { body, rawBody } as never, undefined, sig);
  await expect(
    events.webhook(propertyId, { body, rawBody } as never, undefined, 'bad'),
  ).rejects.toThrow();
  await webhook();
  expect(await webhook()).toMatchObject({ duplicate: true });
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
  await events.drain();
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(1);
  expect(await controller.status(s, o.id)).toMatchObject({ state: 'paid' });
  expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('placed');
  await expect(controller.start(s, other.id, { channel: 'transfer' })).rejects.toThrow(
    'No safe account',
  );
  await active();
  await expect(controller.start(s, other.id, { channel: 'transfer' })).rejects.toThrow(
    'No safe account',
  );
  const staff = new StaffCollections(service);
  const actor = { id: randomUUID() } as never;
  const codes = [lookupCode(o.id).toLowerCase(), slipBarcode(o.id), 'hotelqr:receipt:' + o.id];
  for (const code of codes) {
    expect(await staff.lookup(outletId, actor, code)).toMatchObject({ id: o.id, due: 0 });
  }
  expect(await staff.lookup(outletId, actor, slipBarcode(other.id))).toMatchObject({
    id: other.id,
    due: other.totalMinor,
  });
  await expect(staff.lookup(outletId, actor, '99999999999999999999')).rejects.toThrow(
    'Scan a Guest Check',
  );
  await expect(
    staff.lookup(outletId, actor, 'hotelqr:receipt:' + o.id.slice(0, -12) + '000000000000'),
  ).rejects.toThrow('Slip not found');
  await expect(
    staff.lookup(outletId, { ...(actor as object), lockedStation: true } as never, codes[1]!),
  ).rejects.toThrow();
});
it('simultaneous orders cannot acquire the same account, ambiguous credits are quarantined with dual review', async () => {
  await active();
  const orders = await Promise.all([create(55000), create(55000)]);
  const started = await Promise.allSettled(
    orders.map((o) => controller.start(s, o.id, { channel: 'transfer' })),
  );
  expect(started.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  const o = orders[started.findIndex((x) => x.status === 'fulfilled')];
  const receipt = makeCredit(o.totalMinor);
  await service.receive(propertyId, receipt);
  const review = await db.collectionCredit.findUniqueOrThrow({ where: { ref: receipt.reference } });
  expect(review.state).toBe('review');
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
  const actor = randomUUID();
  await service.resolve(propertyId, review.id, actor, o.number, 'Bank verified', false);
  await expect(
    service.resolve(propertyId, review.id, actor, o.number, 'Second check', true),
  ).rejects.toThrow();
  await service.resolve(propertyId, review.id, randomUUID(), o.number, 'Second check', true);
  expect(await controller.status(s, o.id)).toMatchObject({ state: 'paid' });
});
it('rejects edited bills and holds the number through the unpaid cooldown', async () => {
  await active();
  const o = await create(67000);
  await controller.start(s, o.id, { channel: 'transfer' });
  await db.order.update({ where: { id: o.id }, data: { financialRevision: 2 } });
  await service.expire();
  expect(
    +(await db.collectionAccount.findUniqueOrThrow({ where: { id: acct } })).availableAt -
      Date.now(),
  ).toBeGreaterThan(11 * 3600000);
  await service.receive(propertyId, makeCredit(o.totalMinor));
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
});
it.each(['transfer', 'ussd'] as const)('runs the direct provider flow for %s', async (channel) => {
  await db.property.update({
    where: { id: propertyId },
    data: { collectionPolicy: { ...policy, mode: 'instant' } },
  });
  const o = await create(80000, channel);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) =>
      Response.json({
        status: true,
        data: {
          reference: JSON.parse(init.body).reference,
          display_text: 'Dial *737#',
          account_number: '1234567890',
          account_name: 'QA',
          bank: { name: 'QA' },
          account_expires_at: new Date(Date.now() + 1200000).toISOString(),
        },
      }),
    ),
  );
  const a = await controller.start(s, o.id, { channel, email: 'qa@example.invalid' });
  expect(a).toMatchObject({ state: 'active' });
  if (!('ref' in a)) throw Error();
  await service.receive(propertyId, {
    ...makeCredit(o.totalMinor, a.ref),
    channel: channel === 'transfer' ? 'bank_transfer' : 'ussd',
  });
  expect(await controller.status(s, o.id)).toMatchObject({ state: 'paid' });
});

it('pushes a terminal invoice once, waits for verified funds and links a settlement once', async () => {
  const terminal = 'TERM_TEST';
  await db.property.update({
    where: { id: propertyId },
    data: { collectionPolicy: { ...policy, terminals: [{ terminal, outlet: outletId }] } },
  });
  const o = await create(40000);
  await db.order.update({
    where: { id: o.id },
    data: { status: 'placed', paymentMethod: 'manual_pos', directChannel: null },
  });
  const v = { ...makeCredit(40000), channel: 'pos' };
  const inv = { id: 123, request_code: 'PRQ_qa', offline_reference: '98765' };
  const mock = vi.fn(async (url: string) => {
    const path = url.split('.co/')[1];
    const data =
      path === 'customer'
        ? { customer_code: 'CUS_qa' }
        : path === 'paymentrequest'
          ? inv
          : path.startsWith('paymentrequest/')
            ? { ...inv, transactions: [v] }
            : path.startsWith('terminal/')
              ? { event_id: 'ev' }
              : path.startsWith('settlement?')
                ? [{ id: 456, status: 'success', currency: 'NGN' }]
                : path.includes('/transactions?')
                  ? [v]
                  : v;
    return Response.json({ status: true, data });
  });
  vi.stubGlobal('fetch', mock);
  const start = () =>
    service.start(
      propertyId,
      o.id,
      'staff',
      { channel: 'terminal', terminal, email: 'case@example.invalid' },
      { actor: randomUUID(), outlet: outletId },
    );
  await start();
  await start();
  expect(mock.mock.calls.filter(([url]) => url.includes('terminal/'))).toHaveLength(1);
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
  v.paid_at = new Date().toISOString();
  await service.receive(propertyId, v);
  await service.invoice(propertyId, inv.request_code);
  expect(await service.status(propertyId, o.id)).toMatchObject({ state: 'paid' });
  const { syncSettlements } = await import('./collection-settlements.js');
  const user = await db.user.create({
    data: { name: 'Authorising admin', email: propertyId + '@example.invalid' },
  });
  await db.auditLog.create({
    data: { propertyId, actorType: 'staff', actorId: user.id, action: 'paystack.policy' },
  });
  const sync = async () =>
    syncSettlements(db, await service.gateway(propertyId), propertyId, 'system');
  expect(await sync()).toEqual({ matched: 1, conflicts: 0 });
  await sync();
  expect(await db.settlementLine.count({ where: { outletId, recordedBy: user.id } })).toBe(1);
  await db.settlementLine.deleteMany({ where: { outletId } });
  await db.user.delete({ where: { id: user.id } });
});
it('keeps permanent member accounts out of rotation and posts verified deposits once', async () => {
  const m = await db.loyaltyAccount.create({
    data: { propertyId, name: 'Test member', memberCode: randomUUID(), pinHash: 'test' },
  });
  await db.property.update({
    where: { id: propertyId },
    data: { collectionPolicy: { ...policy, wallets: true } },
  });
  const number = '8' + accountNumber.slice(1);
  await db.collectionAccount.create({
    data: {
      propertyId,
      memberId: m.id,
      number,
      customer: 'CUS_qa',
      name: 'Test',
      bank: 'QA',
      providerId: randomUUID(),
    },
  });
  const o = await create(34000);
  await expect(controller.start(s, o.id, { channel: 'transfer' })).rejects.toThrow(
    'No safe account',
  );
  const v = { ...makeCredit(34000), authorization: { receiver_bank_account_number: number } };
  v.paid_at = new Date().toISOString();
  await service.receive(propertyId, v);
  v.paid_at = new Date().toISOString();
  await service.receive(propertyId, v);
  expect(await db.walletPosting.count({ where: { memberId: m.id, amount: 34000 } })).toBe(1);
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
});
it('enforces overrides on classic methods while automation is disabled', () => {
  const p = { ...policy, enabled: false, rulesOnly: true };
  expect(
    available({ collectionPolicy: p, checkoutMethods: ['cash_on_delivery'] }, outletId, 'guest'),
  ).toEqual([]);
  expect(
    available({ collectionPolicy: p, checkoutMethods: ['cash_on_delivery'] }, outletId, 'desktop'),
  ).toEqual(['cash_on_delivery']);
});

it.each([
  [100000, 100000, ''],
  [110000, 109999, 'Short payment'],
  [120000, 120001, 'Excess payment'],
  [130000, 156000, 'Large excess payment'],
  [140000, 140000, 'Conflicting payment instructions'],
] as const)(
  'assigns manual POS on placement and safely handles ₦%i against %i',
  async (amount, received, reason) => {
    const { assignAtPlacement, receiptTransfers } = await import('./collections.service.js');
    const hotel = await db.property.update({
      where: { id: propertyId },
      data: {
        collectionPolicy: {
          ...policy,
          rules: [{ outlet: '*', surface: 'desktop', methods: ['manual_pos', 'transfer'] }],
        },
      },
    });
    const original = await create(amount);
    const o = await db.order.update({
      where: { id: original.id },
      data: { paymentMethod: 'manual_pos', status: 'placed', directChannel: null },
    });
    await active();
    const assign = async () =>
      db.$transaction((tx) => assignAtPlacement(tx, o, hotel, 'desktop', randomUUID()));
    await assign();
    await assign();
    const a = await db.collectionAllocation.findFirstOrThrow({ where: { orderId: o.id } });
    expect(a.mode).toBe('pool');
    expect(await db.collectionAllocation.count({ where: { orderId: o.id } })).toBe(1);
    // Give the conflict a distinct, unused reference. Borrowing another test's
    // reference can correctly trigger webhook deduplication before matching.
    const prior =
      reason === 'Conflicting payment instructions'
        ? await db.collectionAllocation.create({
            data: {
              propertyId,
              outletId,
              accountId: acct,
              orderId: (await create(amount)).id,
              ref: randomUUID(),
              mode: 'pool',
              state: 'expired',
              amount,
              revision: a.revision,
              createdAt: new Date(Date.now() - 120000),
              expires: new Date(Date.now() - 60000),
              closedAt: new Date(Date.now() - 60000),
            },
          })
        : null;
    const v = makeCredit(received, prior?.ref);
    await service.receive(propertyId, {
      ...v,
      authorization: {
        ...v.authorization,
        narration: a.ref,
        sender_bank: '  QA\u001fbank\u0000',
        sender_bank_account_number: '1234567890',
      },
    });
    const credit = await db.collectionCredit.findUniqueOrThrow({ where: { ref: v.reference } });
    if (reason) {
      expect(credit.reason).toContain(reason);
      expect(credit.state).toBe('review');
      expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
      expect((await db.collectionAccount.findUniqueOrThrow({ where: { id: acct } })).status).toBe(
        'quarantine',
      );
      return;
    }
    expect(credit.state).toBe('applied');
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.id } })).method).toBe(
      'bank_transfer',
    );
    const proof = async (printSender: boolean, printReference: boolean) => {
      const payments = [{ provider: 'paystack', reference: v.reference }];
      await receiptTransfers(
        db,
        propertyId,
        o.id,
        { ...policy, printSender, printReference },
        payments,
      );
      return payments[0] as { sender?: string; transferReference?: string };
    };
    expect(await proof(true, true)).toMatchObject({
      sender: 'QA bank · ******7890',
      transferReference: v.reference,
    });
    expect((await proof(false, true)).sender).toBeUndefined();
    expect((await proof(true, false)).transferReference).toBeUndefined();
  },
);
import { propose, decide } from './credit-cases.js';
import { enqueue, drainInbox } from './paystack-inbox.js';
import { activate } from './paystack-health.js';
import { PaystackOperations } from './paystack-operations.controller.js';
it('queues only projected fields, retries safely and refuses activation without provider evidence', async () => {
  const e = {
    event: 'charge.success',
    data: { id: 12345788, reference: randomUUID(), authorization: { number: 'sensitive' } },
  };
  expect((await enqueue(db, propertyId, e)).duplicate).toBe(false);
  expect((await enqueue(db, propertyId, e)).duplicate).toBe(true);
  const mock = vi.fn().mockRejectedValueOnce(new Error('private error')).mockResolvedValue('ok');
  await drainInbox(db, mock);
  await db.$executeRaw`update ps_inbox set due=now() where property_id=${propertyId}`;
  await drainInbox(db, mock);
  expect(mock).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(mock.mock.calls)).not.toContain('sensitive');
  const ops = new PaystackOperations(db, service, { verifyStepUp: () => false } as never);
  const actor = { id: randomUUID() } as never;
  const result = await ops.summary(propertyId, actor);
  expect(result.health.verified).toBe(true);
  expect(result.inbox).toContainEqual(
    expect.objectContaining({ ref: e.data.reference, state: 'done', duplicates: 1, attempts: 2 }),
  );
  await expect(ops.act(propertyId, actor, undefined, { type: 'diagnose' })).rejects.toThrow();
  await expect(activate(db, propertyId, policy, [])).rejects.toThrow('diagnostics');
});
it('requires exact conserved amounts and independent approval on reviewed credits, rejects stale bills and duplicates', async () => {
  const a = await create(10000),
    b = await create(30000);
  await db.order.updateMany({
    where: { id: { in: [a.id, b.id] } },
    data: { status: 'placed', paymentMethod: 'manual_pos' },
  });
  const c = await db.collectionCredit.create({
    data: {
      propertyId,
      ref: randomUUID(),
      transactionId: randomUUID(),
      amount: 20000,
      channel: 'dedicated_nuban',
      state: 'review',
      paidAt: new Date(),
      reason: 'unexpected',
    },
  });
  const maker = randomUUID(),
    checker = randomUUID();
  const plan = {
    type: 'propose' as const,
    credit: c.id,
    note: 'Allocate excess',
    lines: [
      { order: a.number, amount: 10000 },
      { order: b.number, amount: 10000 },
    ],
    refund: 0,
    deposit: 0,
  };
  await expect(propose(db, propertyId, maker, { ...plan, refund: 1 })).rejects.toThrow('exactly');
  const first = await propose(db, propertyId, maker, plan);
  const approve = { type: 'approve' as const, id: first.id, note: 'Confirmed bills' };
  await expect(decide(service, propertyId, maker, approve)).rejects.toThrow('independent');
  await db.order.update({ where: { id: b.id }, data: { financialRevision: { increment: 1 } } });
  await expect(decide(service, propertyId, checker, approve)).rejects.toThrow('changed');
  await decide(service, propertyId, checker, { ...approve, type: 'reject' });
  const second = await propose(db, propertyId, maker, plan);
  const confirm = { ...approve, id: second.id };
  await decide(service, propertyId, checker, confirm);
  await expect(decide(service, propertyId, checker, confirm)).rejects.toThrow();
  expect(
    await db.payment.count({
      where: { orderId: { in: [a.id, b.id] }, status: 'captured', amountMinor: 10000 },
    }),
  ).toBe(2);
  const { syncSettlements } = await import('./collection-settlements.js');
  const op = await db.user.create({
    data: { name: 'Reviewer', email: randomUUID() + '@example.invalid' },
  });
  try {
    const gateway = {
      call: async (path: string) =>
        path.startsWith('settlement?')
          ? [{ id: 51, status: 'success', currency: 'NGN' }]
          : [{ reference: c.ref, amount: 20000, currency: 'NGN', status: 'success' }],
    };
    for (let i = 0; i < 2; i++)
      expect(await syncSettlements(db, gateway as never, propertyId, op.id)).toEqual({
        matched: 1,
        conflicts: 0,
      });
    expect(await db.settlementLine.count({ where: { recordedBy: op.id } })).toBe(2);
  } finally {
    await db.settlementLine.deleteMany({ where: { recordedBy: op.id } });
    await db.user.delete({ where: { id: op.id } });
  }
});
