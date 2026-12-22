import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { PricingService } from '../cart/pricing.service.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { BreakfastController } from './breakfast.controller.js';
import { breakfastInput, type Change } from './breakfast.js';
it('tracks one morning, guards room scope, charges only once on delivery and settles through the till', async () => {
  const db = new PrismaClient();
  const p = randomUUID(),
    roomId = randomUUID(),
    other = randomUUID(),
    outletId = randomUUID();
  const helper = {
    id: randomUUID(),
    name: 'Breakfast assistant',
    email: randomUUID() + '@example.invalid',
    propertyId: p,
    roles: [{ role: 'accountant', propertyId: p }],
  };
  const actor = {
    id: randomUUID(),
    name: 'QA',
    email: 'qa@example.invalid',
    propertyId: p,
    roles: [
      { role: 'manager', propertyId: p },
      { role: 'cashier', propertyId: p, outletId },
    ],
  };
  const c = new BreakfastController(db, new PricingService(new ConfigService()));
  const till = new ManualPaymentsController(db);
  try {
    await db.property.create({
      data: { id: p, name: 'Breakfast QA', checkoutMethods: ['manual_pos', 'manual_transfer'] },
    });
    await db.room.createMany({
      data: [
        { id: roomId, propertyId: p, number: '314' },
        { id: other, propertyId: p, number: '102' },
      ],
    });
    await db.outlet.create({
      data: { id: outletId, propertyId: p, type: 'in_room_dining', nameI18n: { en: 'Rooms' } },
    });
    const board = () => c.list(p, actor);
    const { day, rooms } = await board();
    expect(rooms).toHaveLength(2);
    expect(rooms[0].people).toBeNull();
    await expect(c.list(randomUUID(), actor)).rejects.toThrow();
    const action = (revision: number, action: Change['action'], extra: Partial<Change> = {}) =>
      breakfastInput.parse({ requestId: randomUUID(), revision, roomId, day, action, ...extra });
    const act = (v: Change) => c.change(p, actor, v);
    await expect(act(action(0, 'vacant', { day: '2000-01-01' }))).rejects.toThrow(/date changed/);
    await expect(act(action(0, 'vacant', { roomId: randomUUID() }))).rejects.toThrow();
    await expect(act(action(0, 'register', { guests: ['1', '2'] }))).rejects.toThrow(/supervisor/);
    await act(
      action(0, 'register', { guests: ['A', 'B', 'C'], reason: 'Approved double and child' }),
    );
    await act(action(1, 'decline', { slots: [2] }));
    await act(action(2, 'request', { slots: [0, 1], mode: 'delivery', meal: 'Omelette' }));
    await act(action(3, 'ready', { slots: [0, 1] }));
    const serving = action(4, 'serve', { slots: [0, 1], method: 'manual_pos' });
    await expect(act({ ...serving, quantity: 3 })).rejects.toThrow(/number of guests/);
    expect(() => breakfastInput.parse({ ...serving, quantity: 0 })).toThrow();
    const responses = await Promise.all([act(serving), act(serving)]);
    expect(responses[0].orderId).toBeTruthy();
    expect(responses[0]).toEqual(responses[1]);
    await expect(act({ ...serving, requestId: randomUUID() })).rejects.toThrow(/updated/);
    await expect(act({ ...serving, revision: 5, requestId: randomUUID() })).rejects.toThrow(
      /served/,
    );
    await act(action(0, 'register', { roomId: other, guests: ['D'] }));
    await act(
      action(1, 'request', { roomId: other, slots: [0], meal: 'Fruit', mode: 'restaurant' }),
    );
    await act(action(2, 'ready', { roomId: other, slots: [0] }));
    expect(await act(action(3, 'serve', { roomId: other, slots: [0] }))).toEqual({ orderId: null });
    await act(action(4, 'add', { roomId: other, guests: ['Additional'] }));
    const approve = action(5, 'approve', { roomId: other, slots: [1], reason: 'Extra approved' });
    await expect(c.change(p, { ...actor, roles: actor.roles.slice(1) }, approve)).rejects.toThrow(
      /Forbidden/,
    );
    await expect(
      act(action(5, 'request', { roomId: other, slots: [1], mode: 'restaurant', meal: 'Juice' })),
    ).rejects.toThrow(/Refresh/);
    await act(approve);
    await act(action(6, 'missed', { roomId: other, slots: [1] }));
    const posted = await board();
    expect(posted.rooms[0].people?.[1].status).toBe('missed');
    expect(posted.bills).toHaveLength(1);
    expect(posted.rooms[1].people?.map((g) => g.status)).toEqual(['served', 'served', 'declined']);
    const bill = posted.bills[0];
    expect(bill).toMatchObject({ total: 100000, due: 100000 });
    expect(await till.paymentMethod(outletId, actor, bill.number)).toMatchObject({
      destination: 'Room 314',
      dueMinor: 100000,
    });
    await till.confirm(outletId, bill.id, actor, {
      expectedMethod: 'manual_pos',
      amountMinor: 100000,
      reference: randomUUID(),
    });
    expect((await board()).bills[0].due).toBe(0);
    expect(await db.auditLog.count({ where: { propertyId: p, action: 'breakfast.serve' } })).toBe(
      2,
    );
    // A new trip is independently billable even after the first bill is settled.
    await act(action(5, 'reset', { slots: [2], reason: 'Guest returned before breakfast ended' }));
    await act(action(6, 'request', { slots: [2], mode: 'delivery', meal: 'Toast' }));
    await act(action(7, 'ready', { slots: [2] }));
    await expect(act(action(8, 'serve', { slots: [2] }))).rejects.toThrow(/payment method/);
    await act(action(8, 'serve', { slots: [2], method: 'manual_transfer' }));
    const later = await board();
    expect(later.bills).toHaveLength(2);
    expect(later.bills.reduce((sum, b) => sum + b.total, 0)).toBe(200000);
    expect(later.bills.reduce((sum, b) => sum + b.due, 0)).toBe(100000);
    expect((await c.list(p, actor, '2000-01-01')).rooms.every((r) => r.people === null)).toBe(true);
    await db.user.create({
      data: {
        id: helper.id,
        email: helper.email,
        name: helper.name,
        propertyId: p,
        passwordHash: 'disabled',
        roleAssignments: { create: { propertyId: p, role: 'accountant', scope: 'hotel' } },
      },
    });
    expect(await c.available(p, helper)).toEqual({ view: false });
    await expect(c.list(p, helper)).rejects.toThrow(/access/);
    await db.$executeRaw`INSERT INTO breakfast_permissions ("propertyId","userId",overrides,revision,"updatedBy") VALUES (${p},${helper.id},'{"prepare":true}',1,${actor.id})`;
    const access = await c.list(p, helper);
    expect(access.rights).toMatchObject({
      view: true,
      prepare: true,
      approve: false,
      payment: false,
      occupancy: false,
    });
    expect(access.bills).toEqual([]);
    await expect(c.list(p, helper, '2000-01-01')).rejects.toThrow(/reports/);
    await expect(c.change(p, helper, action(9, 'vacant'))).rejects.toThrow(/Forbidden/);
    await expect(c.report(p, helper, day, day)).rejects.toThrow(/reports/);
    await expect(c.report(p, actor, day, '2099-01-01')).rejects.toThrow();
    await expect(c.report(p, actor, '2000-01-01', day)).rejects.toThrow();
    const yesterday = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
    const rollup = await c.report(p, actor, yesterday, day);
    expect(rollup.calendarDays).toBe(2);
    expect(rollup.days).toHaveLength(1);
    expect(rollup.totals).toMatchObject({
      occupied: 2,
      guests: 5,
      served: 4,
      delivered: 3,
      dineIn: 1,
      missed: 1,
      deliveries: 2,
      units: 2,
      billed: 200000,
      due: 100000,
    });
    expect(rollup.meals).toContainEqual({ name: 'Omelette', count: 2 });
    expect(rollup.methods).toContainEqual({ method: 'manual_pos', billed: 100000, due: 0 });
    expect(JSON.stringify(rollup)).not.toContain('Additional');
    const unpaid = later.bills.find((b) => b.due)!;
    const payment = {
      expectedMethod: 'manual_transfer' as const,
      amountMinor: 100000,
      reference: randomUUID(),
    };
    await expect(till.confirmBreakfast(outletId, unpaid.id, helper, payment)).rejects.toThrow(
      /payment access/,
    );
    await db.$executeRaw`UPDATE breakfast_permissions SET overrides='{"payment":true}' WHERE "userId"=${helper.id}`;
    await till.confirmBreakfast(outletId, unpaid.id, helper, payment);
    expect((await board()).bills.every((b) => !b.due)).toBe(true);
    await db.$executeRaw`UPDATE breakfast_permissions SET overrides='{"payment":true,"view":false}' WHERE "userId"=${helper.id}`;
    await expect(c.list(p, helper)).rejects.toThrow(/access/);
    await db.roleAssignment.deleteMany({ where: { userId: helper.id } });
    expect(
      await db.$queryRaw`SELECT 1 FROM breakfast_permissions WHERE "userId"=${helper.id}`,
    ).toEqual([]);
    await expect(act(action(9, 'vacant', { reason: 'Turnover' }))).rejects.toThrow(/existing/);
    await expect(act(action(9, 'reset', { slots: [2], reason: 'Invalid reset' }))).rejects.toThrow(
      /served/,
    );
  } finally {
    await db.roleAssignment.deleteMany({ where: { userId: helper.id } });
    await db.user.deleteMany({ where: { id: helper.id } });
    await db.$executeRaw`DELETE FROM breakfast_register WHERE "propertyId"=${p}`;
    const order = { order: { propertyId: p } };
    await db.payment.deleteMany({ where: order });
    await db.orderEvent.deleteMany({ where: order });
    await db.orderItem.deleteMany({ where: order });
    await db.order.deleteMany({ where: { propertyId: p } });
    await db.outletMenuItem.deleteMany({ where: { outletId } });
    await db.menuItem.deleteMany({ where: { propertyId: p } });
    await db.room.deleteMany({ where: { propertyId: p } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
