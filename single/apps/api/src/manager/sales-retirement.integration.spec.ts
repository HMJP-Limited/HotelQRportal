import { randomUUID } from 'node:crypto';
import { TenantPrismaClient as PrismaClient, salesLedger } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { beforeAll, afterAll, it, expect } from 'vitest';
import { reloadActor } from './transaction-policy.js';
import {
  access,
  commit,
  savePrefs,
  selectSales,
  decision,
  archiveInfo,
} from './sales-retirement.js';
const db = new PrismaClient(),
  propertyId = randomUUID(),
  outletId = randomUUID(),
  userId = randomUUID();
beforeAll(async () => {
  await db.property.create({ data: { id: propertyId, name: 'Archive test' } });
  await db.outlet.create({
    data: { id: outletId, propertyId, type: 'restaurant', nameI18n: { en: 'Test restaurant' } },
  });
  await db.user.create({
    data: {
      id: userId,
      propertyId,
      name: 'Owner',
      status: 'active',
      email: userId + '@example.invalid',
      roleAssignments: { create: { propertyId, role: 'group_admin' } },
    },
  });
});
afterAll(async () => {
  await db.$disconnect();
});

it('uses hotel-local exclusive cutoffs, keeps the ledger, prevents stale writes and supports selective restoration', async () => {
  const a = await reloadActor(db, userId);
  const zone = 'Africa/Lagos';
  const filter = { state: 'active' as const, until: '2024-12-23T08:00' };
  const create = (number: string, when: string) =>
    db.order.create({
      data: {
        propertyId,
        outletId,
        number: randomUUID() + number,
        paymentMethod: 'manual_pos',
        status: 'placed',
        totalMinor: 50000,
        subtotalMinor: 50000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        placedAt: new Date(when),
      },
    });
  const one = await create('first', '2024-12-23T06:59:59Z'),
    two = await create('second', '2024-12-22T06:59:59Z');
  await create('boundary', '2024-12-23T07:00:00Z');
  const payment = await db.payment.create({
    data: {
      orderId: one.id,
      provider: 'manual',
      method: 'manual_pos',
      status: 'captured',
      amountMinor: 50000,
      capturedAt: new Date(),
      idempotencyKey: randomUUID(),
    },
  });
  const preview = () => selectSales(db, propertyId, zone, filter);
  const rows = await preview();
  expect(rows.map((x) => x.status)).toEqual(['paid', 'due']);
  const input = decision.parse({
    mode: 'retire',
    label: 'Test batch',
    reason: 'Test data only',
    reviewed: true,
    exceptions: true,
    criteria: filter,
    rows: rows.map(({ id, stamp }) => ({ id, stamp })),
  });
  const apply = (request: typeof input) =>
    db.$transaction((tx) => commit(tx, propertyId, a, request));
  await expect(apply({ ...input, exceptions: false })).rejects.toThrow();
  await expect(apply({ ...input, rows: [input.rows[0], input.rows[0]] })).rejects.toThrow();
  await db.order.update({ where: { id: two.id }, data: { revision: { increment: 1 } } });
  await expect(apply(input)).rejects.toThrow();
  expect(await preview()).toHaveLength(2);
  const { id: batch } = await apply({ ...input, rows: await preview() });
  expect(await preview()).toHaveLength(0);
  await runWithTenantScope([propertyId], async () => {
    expect(await db.order.count({ where: { propertyId } })).toBe(1);
    expect(await db.order.findUnique({ where: { id: one.id } })).toBeNull();
    expect(await db.payment.findMany({ where: { orderId: one.id } })).toHaveLength(0);
    expect(await salesLedger(true, async () => db.order.count({ where: { propertyId } }))).toBe(3);
    expect(await db.order.findUnique({ where: { id: one.id } })).toBeNull();
  });
  expect(
    await db.$queryRaw`select id from active_orders where "propertyId"=${propertyId}`,
  ).toHaveLength(1);
  await expect(db.order.delete({ where: { id: one.id } })).rejects.toThrow();
  expect(
    await db.$queryRaw`select order_id from sales_retirement_snapshots where batch_id=${batch}`,
  ).toHaveLength(2);
  const archived = { state: 'archive' as const, batch };
  for (const count of [2, 1]) {
    const remaining = await selectSales(db, propertyId, zone, archived);
    expect(remaining).toHaveLength(count);
    await apply({ ...input, mode: 'restore', criteria: archived, rows: remaining.slice(0, 1) });
  }
  expect(await db.payment.findUnique({ where: { id: payment.id } })).toEqual(payment);
  expect(await db.order.findUnique({ where: { id: one.id } })).toEqual(one);
  expect((await archiveInfo(db, propertyId, a)).history).toHaveLength(3);
});
it('restricts archive writes to hotel-wide super admins and rejects stale settings', async () => {
  const a = await reloadActor(db, userId);
  const other = { ...a, roles: a.roles.map((r) => ({ ...r, role: 'property_admin' as const })) };
  await expect(access(db, propertyId, other)).rejects.toThrow();
  const change = () =>
    db.$transaction((tx) =>
      savePrefs(tx, propertyId, a, {
        start: null,
        days: 45,
        version: 0,
        reason: 'QA test settings',
        adminRead: true,
      }),
    );
  await change();
  await expect(change()).rejects.toThrow();
  expect((await access(db, propertyId, other)).owner).toBe(false);
  await expect(access(db, propertyId, other, true)).rejects.toThrow();
});
