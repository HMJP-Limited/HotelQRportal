import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AuthService } from '../auth/auth.service.js';
import { ManagerService } from './manager.service.js';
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

it('prevents deletion of captured orders even with owner step-up and acknowledgement', async () => {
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
  expect(outcomes.every((r) => r.status === 'rejected')).toBe(true);
  expect(await db.order.findUnique({ where: { id: o.id } })).not.toBeNull();
  expect(await db.payment.findUnique({ where: { id: payment.id } })).toMatchObject({
    status: 'captured',
    orderId: o.id,
  });
  expect(await db.auditLog.count({ where: { targetId: o.id, action: 'order.deleted' } })).toBe(0);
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

it('retains paid cash receipts and table check history', async () => {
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
  await expect(api.deleteOrder(confirmation, 'verified', u)).rejects.toMatchObject({ status: 409 });
  expect(await db.cashCollection.count({ where: { shiftId: shift.id } })).toBe(2);
  expect((await db.diningCheck.findUniqueOrThrow({ where: { id: check.id } })).closedAt).toBeNull();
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

it('preserves duplicate evidence, requires independent approval, and reverses once without issuing a refund', async () => {
  const u = await owner(),
    other = randomUUID();
  await db.user.create({
    data: {
      id: other,
      name: 'Reviewer',
      propertyId,
      status: 'active',
      email: other + '@example.invalid',
      roleAssignments: { create: { propertyId, outletId, role: 'cashier', scope: 'outlet' } },
    },
  });
  const reviewer = await reloadActor(db, other);
  for (const role of [
    'accountant',
    'hotel_manager',
    'manager',
    'director',
    'property_admin',
    'group_admin',
  ]) {
    await db.roleAssignment.updateMany({ where: { userId: other }, data: { role } });
    await expect(api.reversals(propertyId, await reloadActor(db, other))).resolves.toBeInstanceOf(
      Array,
    );
  }
  await db.roleAssignment.updateMany({ where: { userId: other }, data: { role: 'cashier' } });
  const product = await db.menuItem.create({
    data: {
      propertyId,
      sku: randomUUID(),
      baseNameI18n: { en: 'Water' },
      baseDescI18n: {},
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const x = await db.outletMenuItem.create({
    data: { outletId, menuItemId: product.id, priceMinor: 90000 },
  });
  const place = async () => {
    const bill = await create();
    const o = await db.order.update({
      where: { id: bill.id },
      data: {
        status: 'placed',
        items: {
          create: {
            outletMenuItemId: x.id,
            menuItemSnapshot: {},
            quantity: 1,
            unitPriceMinor: 90000,
            linePriceMinor: 90000,
          },
        },
      },
    });
    await db.payment.create({
      data: {
        orderId: o.id,
        method: 'manual_pos',
        provider: 'hotel_manual',
        providerRef: randomUUID(),
        status: 'captured',
        amountMinor: o.totalMinor,
        idempotencyKey: randomUUID(),
        currency: o.currency,
        paidAt: new Date(),
      },
    });
    return o;
  };
  const o = await place(),
    keep = await place();
  const b = {
    action: 'request' as const,
    order: o.id,
    revision: o.financialRevision,
    amount: o.totalMinor,
    kind: 'duplicate' as const,
    replacement: keep.number,
    reason: 'Entered twice',
    evidence: 'Terminal journal 571 confirms one charge',
    noFunds: true as const,
  };
  await expect(api.reversal(propertyId, u, b)).rejects.toMatchObject({ status: 403 });
  await expect(
    api.reversal(propertyId, u, { ...b, replacement: o.number }, 'verified'),
  ).rejects.toThrow();
  await expect(api.reversal(propertyId, reviewer, b, 'verified')).rejects.toMatchObject({
    status: 403,
  });
  const { id } = await api.reversal(propertyId, u, b, 'verified');
  await expect(api.reversal(propertyId, u, b, 'verified')).rejects.toThrow();
  const decision = {
    action: 'approve' as const,
    id,
    reason: 'Terminal matched',
    verified: true as const,
  };
  await expect(api.reversal(propertyId, u, decision, 'verified')).rejects.toMatchObject({
    status: 403,
  });
  await expect(api.reversal(propertyId, reviewer, decision, 'verified')).rejects.toMatchObject({
    status: 403,
  });
  await db.$executeRaw`insert into staff_page_grants(assignment_id,user_id,property_id,outlet_id,role,tasks) select id,"userId","propertyId","outletId",role,ARRAY['orders.reverse_approve'] from role_assignments where "userId"=${other}`;
  expect(await api.reversals(propertyId, reviewer)).toMatchObject([{ id, canDecide: true }]);
  await expect(api.reversal(propertyId, reviewer, decision, 'verified')).resolves.toMatchObject({
    state: 'approved',
  });
  await expect(api.reversal(propertyId, reviewer, decision, 'verified')).rejects.toThrow();
  expect(await db.order.findUnique({ where: { id: o.id } })).toMatchObject({ status: 'voided' });
  expect(await db.payment.findFirst({ where: { orderId: o.id } })).toMatchObject({
    status: 'voided',
    amountMinor: 90000,
  });
  expect(await db.payment.findFirst({ where: { orderId: keep.id } })).toMatchObject({
    status: 'captured',
  });
  expect(
    await db.auditLog.count({
      where: { targetId: o.id, action: { startsWith: 'order.reversal_' } },
    }),
  ).toBe(2);
  const err = await place();
  const req = await api.reversal(
    propertyId,
    u,
    { ...b, order: err.id, kind: 'entry_error', replacement: undefined },
    'verified',
  );
  await db.order.update({ where: { id: err.id }, data: { financialRevision: { increment: 1 } } });
  await expect(
    api.reversal(propertyId, reviewer, { ...decision, id: req.id }, 'verified'),
  ).rejects.toThrow();
  await api.reversal(
    propertyId,
    reviewer,
    { action: 'reject', id: req.id, reason: 'Evidence changed' },
    'verified',
  );
  expect(await db.payment.findFirst({ where: { orderId: err.id } })).toMatchObject({
    status: 'captured',
  });
});

it('limits accountant void authority to verified fully paid bills and requires independent approval', async () => {
  const uid = randomUUID();
  await db.user.create({
    data: {
      id: uid,
      propertyId,
      name: 'Accounts',
      status: 'active',
      email: uid + '@example.invalid',
      roleAssignments: { create: { propertyId, outletId, role: 'accountant', scope: 'outlet' } },
    },
  });
  const staff = await reloadActor(db, uid);
  const service = new ManagerService(
    db,
    { log: async () => {} } as never,
    {} as never,
    {} as never,
    {} as never,
    { get: () => undefined } as never,
  );
  const controller = new TransactionsController(db, service, {
    verifyStepUp: (v: string) => v === 'verified',
  } as AuthService);
  const order = await create('online');
  await db.order.update({ where: { id: order.id }, data: { status: 'placed' } });
  const body = {
    id: order.id,
    key: randomUUID(),
    reason: 'Duplicate online bill',
    amount: order.totalMinor,
    revision: order.financialRevision,
  };
  await expect(controller.paidVoid(staff, body)).rejects.toMatchObject({ status: 403 });
  await expect(controller.paidVoid(staff, body, 'verified')).rejects.toMatchObject({ status: 409 });
  await db.payment.create({
    data: {
      orderId: order.id,
      provider: 'paystack',
      providerRef: randomUUID(),
      status: 'captured',
      amountMinor: order.totalMinor,
      idempotencyKey: randomUUID(),
      method: 'online',
      currency: order.currency,
      paidAt: new Date(),
    },
  });
  await expect(
    service.requestAction(
      order.id,
      { action: 'refund', reason: body.reason },
      randomUUID(),
      staff,
      true,
    ),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    controller.paidVoid(staff, { ...body, revision: 99 }, 'verified'),
  ).rejects.toMatchObject({ status: 409 });
  const res = await controller.paidVoid(staff, body, 'verified');
  expect(res.status).toBe('pending');
  expect((await controller.paidVoid(staff, body, 'verified')).id).toBe(res.id);
  await expect(service.approve(res.id, 'Self approval', staff, true)).rejects.toMatchObject({
    status: 403,
  });
  await db.roleAssignment.updateMany({ where: { userId: uid }, data: { role: 'supervisor' } });
  await expect(controller.paidVoid(staff, body, 'verified')).rejects.toMatchObject({ status: 403 });
});
