import { retiredReference } from '../finance/recorded-method.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AuthService } from '../auth/auth.service.js';
import type { ManagerService } from './manager.service.js';
import { nextOrderNumber } from '../order/order-number.js';
import { reloadActor } from './transaction-policy.js';
import { TransactionsController } from './transactions.controller.js';
import { deletion } from './order-deletion.js';

const db = new PrismaClient(),
  propertyId = randomUUID(),
  outletId = randomUUID(),
  userId = randomUUID();
const api = new TransactionsController(
  db,
  {} as ManagerService,
  { verifyStepUp: (v: string) => v === 'verified' } as AuthService,
);
const day = '2026-12-22';
const next = (key: string) => db.$transaction((tx) => nextOrderNumber(tx, outletId, day, key));
const create = async (method = 'manual_pos') => {
  const idempotencyKey = randomUUID();
  return db.order.create({
    data: {
      propertyId,
      outletId,
      idempotencyKey,
      number: await next(idempotencyKey),
      paymentMethod: method,
      totalMinor: 90000,
      subtotalMinor: 90000,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
};
const owner = () => reloadActor(db, userId);
const body = async (o: { id: string; number: string }) => {
  const result = await api.options(outletId, await owner(), o.number);
  if (!('deletion' in result) || !result.deletion) throw new Error('missing preview');
  return deletion.parse({
    orderId: o.id,
    outletId,
    number: o.number,
    version: result.deletion.version,
    reason: 'Duplicate ticket',
    confirmPermanent: true,
    acknowledgePayment: result.deletion.payment,
  });
};

beforeAll(async () => {
  await db.property.create({ data: { id: propertyId, name: 'Deletion test' } });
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

it('rejects stale permissions, wrong scope, locked stations, wrong number and missing step-up', async () => {
  const o = await create(),
    u = await owner(),
    b = await body(o);
  expect(deletion.safeParse({ ...b, confirmPermanent: false }).success).toBe(false);
  expect(deletion.safeParse({ ...b, reason: '   ' }).success).toBe(false);
  for (const role of ['manager', 'property_admin', 'cashier']) {
    const staff = { ...u, roles: [{ role, propertyId }] };
    await expect(api.deleteOrder(b, 'verified', staff)).rejects.toMatchObject({ status: 403 });
  }
  expect(
    await api.options(outletId, { ...u, roles: [{ role: 'manager', propertyId }] }, o.number),
  ).not.toHaveProperty('deletion');
  await expect(
    api.deleteOrder(b, 'verified', { ...u, lockedStation: 'bar' }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    api.deleteOrder(b, 'verified', {
      ...u,
      roles: [{ role: 'group_admin', propertyId, outletId }],
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    api.deleteOrder(b, 'verified', {
      ...u,
      roles: [{ role: 'group_admin', propertyId: randomUUID() }],
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(api.deleteOrder(b, '', u)).rejects.toMatchObject({ status: 403 });
  await expect(api.deleteOrder({ ...b, number: 'wrong' }, 'verified', u)).rejects.toMatchObject({
    status: 409,
  });
  await db.roleAssignment.updateMany({ where: { userId }, data: { role: 'manager' } });
  try {
    await expect(api.deleteOrder(b, 'verified', u)).rejects.toMatchObject({ status: 403 });
  } finally {
    await db.roleAssignment.updateMany({ where: { userId }, data: { role: 'group_admin' } });
  }
  expect(await db.order.count({ where: { id: o.id } })).toBe(1);
  expect(await db.auditLog.count({ where: { targetId: o.id, action: 'order.deleted' } })).toBe(0);
});

it('requires fresh confirmation after collection even if order status did not change and audits exactly one deletion', async () => {
  const o = await create(),
    u = await owner(),
    old = await body(o);
  const payment = await db.payment.create({
    data: {
      orderId: o.id,
      method: 'manual_pos',
      provider: 'hotel_manual',
      providerRef: randomUUID(),
      status: 'captured',
      amountMinor: o.totalMinor,
      idempotencyKey: randomUUID(),
    },
  });
  await expect(
    api.deleteOrder({ ...old, acknowledgePayment: true }, 'verified', u),
  ).rejects.toMatchObject({ status: 409 });
  const b = await body(o);
  expect(b.acknowledgePayment).toBe(true);
  await expect(
    api.deleteOrder({ ...b, acknowledgePayment: false }, 'verified', u),
  ).rejects.toMatchObject({ status: 409 });
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(1);
  const outcomes = await Promise.allSettled([1, 2].map(() => api.deleteOrder(b, 'verified', u)));
  expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await db.order.findUnique({ where: { id: o.id } })).toBeNull();
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(0);
  expect(await db.webhookEvent.count({ where: { aggregateId: payment.id } })).toBe(0);
  expect(
    await db.auditLog.findMany({ where: { targetId: o.id, action: 'order.deleted' } }),
  ).toMatchObject([
    {
      actorId: userId,
      propertyId,
      reason: b.reason,
      before: { number: o.number, payments: [{ id: payment.id, amountMinor: o.totalMinor }] },
      after: { paymentAcknowledged: true, refundIssued: false },
    },
  ]);
  expect(await retiredReference(db, propertyId, payment.providerRef!)).toBeTruthy();
  await expect(next(o.idempotencyKey!)).rejects.toMatchObject({ status: 409 });
  expect(await next(randomUUID())).not.toBe(o.number);
});

it('releases unpaid reservations, removes items and prep tickets, and leaves other orders and their numbering intact', async () => {
  const o = await create(),
    other = await create(),
    u = await owner();
  const menu = await db.menuItem.create({
    data: {
      propertyId,
      sku: randomUUID(),
      baseNameI18n: { en: 'Meal' },
      baseDescI18n: { en: 'Meal' },
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const binding = await db.outletMenuItem.create({
    data: { outletId, menuItemId: menu.id, priceMinor: 90000, availabilityWindows: ['all_day'] },
  });
  const item = await db.orderItem.create({
    data: {
      orderId: o.id,
      outletMenuItemId: binding.id,
      menuItemSnapshot: { name: 'Meal' },
      quantity: 1,
      unitPriceMinor: 90000,
      linePriceMinor: 90000,
    },
  });
  const balance = await db.stockBalance.create({
    data: { menuItemId: menu.id, propertyId, onHand: 4, reserved: 1 },
  });
  await db.stockReservation.create({
    data: { propertyId, orderId: o.id, orderItemId: item.id, balanceId: balance.id, quantity: 1 },
  });
  await db.$executeRaw`insert into prep_orders values (${o.id},${outletId},1,'{}')`;
  await db.$executeRaw`insert into prep_tickets(id,order_id,destination,section,lines) values(${randomUUID()},${o.id},${outletId},'food','[]')`;
  const b = await body(o);
  expect(b.acknowledgePayment).toBe(false);
  await api.deleteOrder(b, 'verified', u);
  expect(await db.orderItem.count({ where: { orderId: o.id } })).toBe(0);
  expect(await db.$queryRaw`select id from prep_tickets where order_id=${o.id}`).toEqual([]);
  expect(await db.stockBalance.findUnique({ where: { id: balance.id } })).toMatchObject({
    onHand: 4,
    reserved: 0,
  });
  expect(await db.order.count({ where: { id: other.id } })).toBe(1);
  expect(Number((await next(randomUUID())).split('-').pop())).toBe(
    Number(other.number.split('-').pop()) + 1,
  );
});

it('blocks unresolved payments and keeps them intact', async () => {
  const o = await create('card');
  await db.payment.create({
    data: {
      orderId: o.id,
      method: 'card',
      provider: 'test',
      status: 'pending',
      amountMinor: o.totalMinor,
      idempotencyKey: randomUUID(),
    },
  });
  await expect(api.deleteOrder(await body(o), 'verified', await owner())).rejects.toMatchObject({
    status: 409,
  });
  expect(await db.payment.count({ where: { orderId: o.id } })).toBe(1);
});

it('removes only the selected cash receipt and closes a table check only after its final order', async () => {
  const u = await owner();
  const table = await db.table.create({ data: { outletId, label: 'T1' } });
  const check = await db.diningCheck.create({
    data: { outletId, tableId: table.id, openedBy: userId },
  });
  const day = await db.businessDay.create({
    data: {
      propertyId,
      outletId,
      businessDate: new Date(),
      openedBy: userId,
      openingFloatMinor: 0,
    },
  });
  const shift = await db.tillShift.create({
    data: { businessDayId: day.id, cashierId: userId, openingMinor: 0, registerName: 'Test' },
  });
  const first = await create('cash_on_delivery'),
    last = await create('cash_on_delivery');
  for (const o of [first, last]) {
    await db.order.update({
      where: { id: o.id },
      data: { diningCheckId: check.id, tableId: table.id },
    });
    await db.cashCollection.create({
      data: {
        orderId: o.id,
        amountMinor: o.totalMinor,
        tenderedMinor: o.totalMinor,
        collectorId: userId,
        shiftId: shift.id,
        requestId: randomUUID(),
      },
    });
  }
  const confirmation = await body(first);
  expect(confirmation.acknowledgePayment).toBe(true);
  await api.deleteOrder(confirmation, 'verified', u);
  expect(await db.cashCollection.findMany({ where: { shiftId: shift.id } })).toMatchObject([
    { orderId: last.id },
  ]);
  expect((await db.diningCheck.findUniqueOrThrow({ where: { id: check.id } })).closedAt).toBeNull();
  await api.deleteOrder(await body(last), 'verified', u);
  expect((await db.diningCheck.findUniqueOrThrow({ where: { id: check.id } })).closedBy).toBe(
    userId,
  );
});

it('rechecks settlement links after preview without disturbing the captured payment', async () => {
  const order = await create();
  const payment = await db.payment.create({
    data: {
      orderId: order.id,
      provider: 'hotel_manual',
      method: order.paymentMethod,
      amountMinor: order.totalMinor,
      idempotencyKey: randomUUID(),
      status: 'captured',
    },
  });
  const confirmed = await body(order);
  const line = await db.settlementLine.create({
    data: {
      paymentId: payment.id,
      outletId,
      provider: payment.provider,
      reference: randomUUID(),
      currency: order.currency,
      amountMinor: order.totalMinor,
      batch: randomUUID(),
      recordedBy: userId,
    },
  });
  await expect(api.deleteOrder(confirmed, 'verified', await owner())).rejects.toMatchObject({
    status: 409,
  });
  expect(await db.settlementLine.findUnique({ where: { id: line.id } })).toMatchObject({
    paymentId: payment.id,
  });
  expect(await db.payment.findUnique({ where: { id: payment.id } })).toMatchObject({
    orderId: order.id,
  });
  expect(await db.auditLog.count({ where: { targetId: order.id, action: 'order.deleted' } })).toBe(
    0,
  );
});
