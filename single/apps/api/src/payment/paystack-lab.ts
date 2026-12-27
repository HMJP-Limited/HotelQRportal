import { mismatch } from './collections-policy.js';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PrismaClient, Prisma } from '@prisma/client';
import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ReportCrypto } from '../reports/report-storage.js';
import {
  bankAccount,
  checkSignature,
  CollectionGateway,
  verified,
  type Verified,
} from './collection-gateway.js';
import { audit } from './collections.service.js';
import { enroll } from './paystack-compliance.js';

export const scenarios = ['exact', 'short', 'excess', 'late', 'duplicate'] as const;
const credentials = z.object({
  secretKey: z
    .string()
    .trim()
    .regex(/^sk_test_[A-Za-z0-9_-]{12,150}$/),
  webhookSecret: z.string().trim().max(250).optional(),
});
const amount = z.int().min(100).max(1000000000);
const scope = (p: string) => 'paystack-test:' + p;
export const labInputs = [
  z.object({ type: z.literal('terminal'), device: z.uuid(), enabled: z.boolean() }).strict(),
  z.object({ type: z.literal('testConnection') }).strict(),
  z
    .object({
      type: z.literal('verifyTest'),
      ref: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9_.=-]{1,200}$/),
    })
    .strict(),
  credentials.extend({ type: z.literal('testKeys'), revision: z.int().nonnegative() }).strict(),
  z.object({ type: z.literal('removeKeys'), revision: z.int().nonnegative() }).strict(),
  z
    .object({
      type: z.literal('testPool'),
      amount,
      count: z.int().min(1).max(5),
      request: z.uuid(),
    })
    .strict(),
  z
    .object({ type: z.literal('simulate'), amount, scenario: z.enum([...scenarios, 'all']) })
    .strict(),
  z
    .object({
      type: z.literal('replay'),
      source: z.enum(['simulation', 'sandbox']),
      ref: z.string().min(1).max(200),
    })
    .strict(),
] as const;
type Action = z.infer<(typeof labInputs)[number]>;

async function sandbox(db: PrismaClient, p: string, crypto: ReportCrypto) {
  const [s] = await db.$queryRaw<
    { test_secret: string; test_revision: number }[]
  >`select test_secret,test_revision from ps_compliance where property_id=${p}`;
  if (!s?.test_secret) throw new ConflictException('Save the test secret first.');
  const keys = credentials.parse(JSON.parse(crypto.decrypt(s.test_secret, scope(p))));
  return { gw: new CollectionGateway(keys), generation: s.test_revision };
}

async function record(
  db: Prisma.TransactionClient,
  p: string,
  source: 'simulation' | 'sandbox',
  generation: number,
  scenario: string,
  v: Verified,
  expected: number,
  late: boolean,
  order: string | null = null,
) {
  const result = late
    ? 'Late or inactive instruction'
    : v.amount === expected
      ? 'Matched'
      : mismatch(expected, v.amount, 20);
  const [row] = await db.$queryRaw<
    { deliveries: number; result: string }[]
  >`insert into ps_lab_events(property_id,source,ref,generation,scenario,expected,amount,result,lab_order)
 values(${p},${source},${v.reference},${generation},${scenario},${expected},${v.amount},${result},${order})
 on conflict(property_id,source,ref) do update set deliveries=ps_lab_events.deliveries+1,updated=now()
 where ps_lab_events.generation=excluded.generation and ps_lab_events.amount=excluded.amount and (excluded.lab_order is null or ps_lab_events.lab_order=excluded.lab_order)
 returning deliveries,result`;
  if (!row) throw new ConflictException('Test reference conflict.');
  if (order && row.deliveries === 1 && row.result === 'Matched') {
    const paid =
      await db.$executeRaw`update ps_lab_orders set paid=${new Date(v.paid_at)},reference=${v.reference} where property_id=${p} and id=${order} and amount=${v.amount} and paid is null and date_trunc('second',created)<=${new Date(v.paid_at)} and expires>${new Date(v.paid_at)}`;
    if (!paid) {
      row.result = 'Already paid or outside test window';
      await db.$executeRaw`update ps_lab_events set result=${row.result} where property_id=${p} and source=${source} and ref=${v.reference}`;
    }
  }
  return row.deliveries > 1 ? 'Duplicate ignored' : row.result;
}

export async function simulate(
  db: Prisma.TransactionClient,
  p: string,
  amount: number,
  scenario: string,
  ref: string = 'SIM-' + randomUUID(),
  order: string | null = null,
) {
  const late = scenario === 'late',
    now = Date.now();
  const raw = Buffer.from(
    JSON.stringify({
      event: 'charge.success',
      data: {
        domain: 'test',
        reference: ref,
        id: ref,
        channel: 'dedicated_nuban',
        currency: 'NGN',
        amount:
          scenario === 'short'
            ? amount - 1
            : scenario === 'excess'
              ? amount + Math.ceil(amount / 4)
              : amount,
        status: 'success',
        paid_at: new Date(now - (late ? 3600000 : 0)).toISOString(),
      },
    }),
  );
  const secretKey = randomUUID();
  const signature = createHmac('sha512', secretKey).update(raw).digest('hex');
  async function deliver() {
    checkSignature(raw, undefined, signature, { secretKey });
    const v = verified.parse(JSON.parse(raw.toString()).data);
    return record(
      db,
      p,
      'simulation',
      0,
      scenario,
      v,
      amount,
      Date.parse(v.paid_at) < now - 1800000,
      order,
    );
  }
  const result = await deliver();
  return scenario === 'duplicate' && result === 'Matched' ? deliver() : result;
}
async function verifyTest(
  db: PrismaClient,
  p: string,
  crypto: ReportCrypto,
  ref: string,
  revision: number,
) {
  const { gw, generation } = await sandbox(db, p, crypto);
  if (generation !== revision) throw new ConflictException('The test key changed.');
  const v = verified
    .extend({ domain: z.literal('test'), channel: z.literal('dedicated_nuban') })
    .safeParse(await gw.call('transaction/verify/' + encodeURIComponent(ref)));
  if (!v.success || v.data.reference !== ref)
    throw new BadRequestException('Could not verify this test transfer.');
  const payment = v.data;
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<
      { id: string; expected: number; created: Date }[]
    >`update ps_lab_accounts set unused=false where property_id=${p} and generation=${generation} and exists(select from ps_compliance where property_id=${p} and test_revision=${generation} for share) and state='ready' and number=${payment.authorization?.receiver_bank_account_number ?? ''} and customer=${payment.customer?.customer_code ?? ''} returning id,expected,created`;
    if (!row) throw new ConflictException('No matching test account at this property.');
    const [order] = await tx.$queryRaw<
      { id: string }[]
    >`select id from ps_lab_orders where property_id=${p} and account=${row.id} for update`;
    return record(
      tx,
      p,
      'sandbox',
      generation,
      'Test Bank',
      payment,
      row.expected,
      Date.parse(payment.paid_at) < +row.created - 60000 ||
        Date.parse(payment.paid_at) >= +row.created + 1800000 ||
        Date.parse(payment.paid_at) > Date.now() + 60000,
      order?.id,
    );
  });
}

export async function testCallback(
  db: PrismaClient,
  p: string,
  crypto: ReportCrypto,
  raw: Buffer,
  signed?: string,
  legacy?: string,
) {
  const { gw, generation } = await sandbox(db, p, crypto);
  checkSignature(raw, signed, legacy, gw.keys);
  const event = z
    .object({ event: z.string(), data: z.unknown() })
    .safeParse(JSON.parse(raw.toString()));
  if (!event.success) throw new BadRequestException();
  if (event.data.event === 'charge.success') {
    const charge = z
      .object({
        domain: z.literal('test'),
        reference: z.string().min(1).max(200),
        channel: z.string(),
      })
      .safeParse(event.data.data);
    if (!charge.success) throw new BadRequestException('Test events only.');
    if (charge.data.channel === 'dedicated_nuban')
      await verifyTest(db, p, crypto, charge.data.reference, generation);
  }
  await db.$executeRaw`update ps_compliance set last_callback=now() where property_id=${p} and test_revision=${generation}`;
  return { ok: true };
}

export async function lab(
  db: PrismaClient,
  p: string,
  actor: string,
  crypto: ReportCrypto,
  b: Action,
) {
  await enroll(db, p);
  if (b.type === 'terminal')
    return db.$transaction(async (tx) => {
      if (b.enabled) {
        const added =
          await tx.$executeRaw`insert into ps_lab_terminals(property_id,device,actor) select ${p},id,${actor} from staff_devices where "propertyId"=${p} and id=${b.device} and platform='windows' and status='approved' on conflict do nothing`;
        if (!added) throw new ConflictException('Refresh and choose an approved Windows terminal.');
      } else
        await tx.$executeRaw`delete from ps_lab_terminals where property_id=${p} and device=${b.device}`;
      await audit(tx, p, actor, 'lab.terminal', b.device, { enabled: b.enabled });
      return { message: b.enabled ? 'Terminal testing enabled.' : 'Terminal testing disabled.' };
    });
  if (b.type === 'testKeys' || b.type === 'removeKeys') {
    const value =
      b.type === 'testKeys' ? crypto.encrypt(JSON.stringify(credentials.parse(b)), scope(p)) : null;
    return db.$transaction(async (tx) => {
      if (
        !(await tx.$executeRaw`update ps_compliance set test_secret=${value},test_revision=test_revision+1,last_callback=null where property_id=${p} and test_revision=${b.revision}`)
      )
        throw new ConflictException('Refresh test credentials before updating.');
      await audit(tx, p, actor, 'lab.' + b.type, p);
      return {
        message: value
          ? 'Encrypted test credentials saved. Configure the test webhook below.'
          : 'Test credentials removed.',
      };
    });
  }
  await audit(db, p, actor, 'lab.' + b.type, p);
  if (b.type === 'simulate') {
    const outcomes = [];
    for (const scenario of b.scenario === 'all' ? scenarios : [b.scenario])
      outcomes.push(await simulate(db, p, b.amount, scenario));
    return { message: outcomes.join(' · ') };
  }
  if (b.type === 'replay') {
    const [row] = await db.$queryRaw<
      { scenario: string; expected: number; generation: number }[]
    >`select expected,scenario,generation from ps_lab_events where property_id=${p} and source=${b.source} and ref=${b.ref}`;
    if (!row) throw new ConflictException('Select an existing test event.');
    return {
      message:
        b.source === 'simulation'
          ? await simulate(db, p, row.expected, row.scenario, b.ref)
          : await verifyTest(db, p, crypto, b.ref, row.generation),
    };
  }
  const { gw, generation } = await sandbox(db, p, crypto);
  if (b.type === 'testConnection') {
    const providers = z
      .array(z.object({ provider_slug: z.string().optional(), slug: z.string().optional() }))
      .parse(await gw.call('dedicated_account/available_providers'));
    const found = providers.some((i) => (i.provider_slug ?? i.slug) === 'test-bank');
    return {
      message: found
        ? 'Test key accepted. Test Bank is available.'
        : 'Test key accepted. Test Bank was not listed by Paystack.',
    };
  }
  if (b.type === 'verifyTest')
    return { message: await verifyTest(db, p, crypto, b.ref, generation) };
  let created = 0;
  for (let i = 0; i < b.count; i++) {
    const id = b.request + '-' + i;
    const reserved =
      await db.$executeRaw`insert into ps_lab_accounts(property_id,id,generation,expected,state) values(${p},${id},${generation},${b.amount},'pending') on conflict do nothing`;
    if (!reserved) break;
    try {
      const customer = z.object({ customer_code: z.string().regex(/^CUS_[a-zA-Z0-9]+$/) }).parse(
        await gw.call('customer', {
          first_name: 'Sandbox',
          last_name: 'Tester',
          phone: '08000000000',
          email: 'test-' + id + '@example.com',
        }),
      );
      const a = bankAccount
        .extend({ bank: z.object({ slug: z.literal('test-bank'), name: z.string() }) })
        .parse(
          await gw.call('dedicated_account', {
            customer: customer.customer_code,
            preferred_bank: 'test-bank',
          }),
        );
      if (a.customer.customer_code !== customer.customer_code) throw Error();
      await db.$executeRaw`update ps_lab_accounts set state='ready',number=${a.account_number},bank=${a.bank.name},name=${a.account_name},customer=${customer.customer_code} where property_id=${p} and id=${id}`;
      created++;
    } catch {
      await db.$executeRaw`update ps_lab_accounts set state='review' where property_id=${p} and id=${id}`;
      throw new ConflictException(
        'Check the last request in Paystack test mode before retrying. Batch stopped.',
      );
    }
  }
  return { message: created + ' Test Bank accounts created.' };
}
