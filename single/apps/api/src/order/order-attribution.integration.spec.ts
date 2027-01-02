import { drill } from '../hotel-view/dashboard.js';
import { insights } from '../hotel-view/insights.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { orderAttribution, transferInput } from './order-attribution.js';
import { historyQuery, personalOrders, personalStats } from './assisted-history.js';
import { SummaryController } from '../finance/pos-summary.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

it('moves a batch atomically and preserves entry and payment evidence across staff reports', async () => {
  const db = new PrismaClient(),
    p = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  const make = async (
    role: string,
    outletId?: string,
    status = 'active',
  ): Promise<StaffUserData> => {
    const { id, email, name } = await db.user.create({
      data: {
        propertyId: p,
        name: role + '-' + randomUUID(),
        status,
        email: randomUUID() + '@example.invalid',
        roleAssignments: { create: { role, propertyId: p, outletId } },
      },
    });
    return { id, email, name, propertyId: p, roles: [{ propertyId: p, outletId, role }] };
  };
  try {
    await db.property.create({
      data: { id: p, name: 'Move test', timeZone: 'UTC', baseCurrency: 'NGN' },
    });
    for (const id of [a, b])
      await db.outlet.create({
        data: { propertyId: p, id, type: 'restaurant', nameI18n: { en: id } },
      });
    const owner = await make('group_admin'),
      manager = await make('manager', a),
      dest = await make('waiter'),
      src = await make('waiter'),
      local = await make('waiter', a),
      desk = await make('front_desk'),
      inactive = await make('waiter', undefined, 'disabled');
    const place = async (outletId: string, actorType = 'staff', status = 'placed') => {
      const o = await db.order.create({
        data: {
          propertyId: p,
          outletId,
          status,
          number: randomUUID(),
          paymentMethod: 'manual_pos',
          totalMinor: 50000,
          subtotalMinor: 50000,
          serviceChargeMinor: 0,
          taxMinor: 0,
          events: { create: { actorId: src.id, actorType, revision: 1, toStatus: 'placed' } },
        },
      });
      return { id: o.id, version: 0, total: o.totalMinor };
    };
    const first = await place(a),
      second = await place(b),
      orders = [first, second];
    const change = { staffId: dest.id, reason: 'Entered on behalf of another waiter' };
    const move = (who: StaffUserData, list = orders, target = dest.id) =>
      orderAttribution(db, who, p, { orders: list, change: { ...change, staffId: target } });
    expect(transferInput.safeParse({ orders: [first, first], change }).success).toBe(false);
    expect(transferInput.safeParse({ orders, change: { ...change, reason: '  ' } }).success).toBe(
      false,
    );
    await expect(move(manager)).rejects.toThrow();
    await expect(move(src)).rejects.toThrow();
    await expect(move({ ...owner, lockedStation: 'bar' })).rejects.toThrow();
    await expect(
      move({ ...owner, roles: [{ propertyId: randomUUID(), role: 'group_admin' }] }),
    ).rejects.toThrow();
    const mixed = await make('cashier');
    await db.roleAssignment.create({
      data: { userId: mixed.id, propertyId: p, role: 'manager', outletId: b },
    });
    const leadCashier = await make('cashier');
    await db.staffJobTitle.create({ data: { propertyId: p, name: 'Bar SUPERVISOR' } });
    await db.user.update({ where: { id: leadCashier.id }, data: { jobTitle: 'Bar SUPERVISOR' } });
    const options = await orderAttribution(db, owner, p, { orders: [first] });
    expect(options.staff?.some((u) => u.id === desk.id)).toBe(false);
    expect(options.staff?.map((u) => u.id).sort()).toEqual([dest.id, local.id].sort());
    for (const u of [mixed, leadCashier, manager, owner])
      await expect(move(owner, [first], u.id)).rejects.toThrow(/active order taker/);
    await expect(move(owner, orders, inactive.id)).rejects.toThrow();
    await expect(move(owner, orders, local.id)).rejects.toThrow();
    await expect(move(owner, [first, { ...second, total: 1 }])).rejects.toThrow();
    await expect(move(owner, [first, await place(a, 'guest')])).rejects.toThrow();
    const cancelled = await place(a, 'staff', 'cancelled');
    await expect(move(owner, [first, cancelled])).rejects.toThrow();
    expect(await db.orderAttribution.count({ where: { propertyId: p } })).toBe(0);
    await db.payment.create({
      data: {
        orderId: first.id,
        provider: 'hotel_manual',
        idempotencyKey: randomUUID(),
        method: 'manual_pos',
        status: 'captured',
        amountMinor: 50000,
        currency: 'NGN',
        paidAt: new Date(),
      },
    });
    const payments = await db.payment.findMany({ where: { orderId: first.id } });
    const [x, y] = await Promise.allSettled([move(owner), move(owner, [second, first])]);
    expect([x.status, y.status].sort()).toEqual(['fulfilled', 'rejected']);
    const history = async (actor: StaffUserData) =>
      (await personalOrders(db, actor, p, historyQuery.parse({ day: 'all' }))).orders.map(
        (o) => o.id,
      );
    expect(await history(dest)).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(await history(src)).toEqual([cancelled.id]);
    expect(await personalStats(db, dest, p, { period: 'day' })).toMatchObject({
      total: 2,
      paid: 1,
      pending: 1,
    });
    const reports = new SummaryController(db);
    const report = async (who: StaffUserData) => reports.read(who, { site: a, mode: 'mine_all' });
    expect(await report(dest)).toMatchObject({ totals: { orders: 2 } });
    expect(
      await db.auditLog.count({
        where: { propertyId: p, action: 'order.reassigned', actorId: owner.id },
      }),
    ).toBe(2);
    const viewer = { ...owner, device: randomUUID() };
    const day = new Date().toISOString().slice(0, 10);
    const window = { from: day, to: day };
    const dashboard = await drill(db, viewer, p, 'staff', window);
    expect(dashboard.rows.find((r) => r.id === dest.id)?.note).toContain('2 assigned orders');
    const people = await insights(
      db,
      {} as Parameters<typeof insights>[1],
      viewer,
      p,
      'people',
      window,
    );
    expect(people).toMatchObject({
      activity: expect.arrayContaining([expect.objectContaining({ name: dest.name, orders: 2 })]),
    });
    const supervisor = {
      ...dest,
      grants: [{ propertyId: p, outletId: a, tasks: ['orders.history' as const] }],
    };
    await expect(move(supervisor, [{ ...second, version: 1 }], src.id)).rejects.toThrow();
    await expect(move(supervisor, [{ ...first, version: 1 }], src.id)).rejects.toThrow(
      /supervisor/,
    );
    await move(manager, [{ ...first, version: 1 }], src.id);
    await expect(move(supervisor, [{ ...first, version: 2 }], local.id)).rejects.toThrow();
    await move(manager, [{ ...first, version: 2 }], local.id);
    expect(await history(local)).toEqual([first.id]);
    expect(await db.payment.findMany({ where: { orderId: first.id } })).toEqual(payments);
    expect(
      await db.orderEvent.findFirst({ where: { orderId: first.id, revision: 1 } }),
    ).toMatchObject({ actorId: src.id });
  } finally {
    const where = { propertyId: p };
    await db.payment.deleteMany({ where: { order: where } });
    await db.orderEvent.deleteMany({ where: { order: where } });
    await db.order.deleteMany({ where });
    await db.roleAssignment.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.outlet.deleteMany({ where });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
