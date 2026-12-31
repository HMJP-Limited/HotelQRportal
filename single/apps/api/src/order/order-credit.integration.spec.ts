import { SummaryController } from '../finance/pos-summary.js';
import { ConfigService } from '@nestjs/config';
import { PricingService } from '../cart/pricing.service.js';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { orderAttribution, transferInput } from './order-attribution.js';
import { myTasks } from '../staff/tasks.js';
import { personalStats, historyQuery, allOrders, personalOrders } from './assisted-history.js';
import { BreakfastController } from './breakfast.controller.js';
import { breakfastInput } from './breakfast.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

it('moves only order credit, verifies eligible staff and preserves the creator, financial record and audit history', async () => {
  const db = new PrismaClient();
  const p = randomUUID(),
    o = randomUUID(),
    other = randomUUID();
  try {
    await db.property.create({
      data: { id: p, name: 'Credit test', checkoutMethods: ['manual_pos'], baseCurrency: 'NGN' },
    });
    for (const outletId of [o, other])
      await db.outlet.create({
        data: {
          id: outletId,
          propertyId: p,
          type: outletId === o ? 'in_room_dining' : 'bar',
          nameI18n: { en: outletId === o ? 'Rooms' : 'Pool' },
        },
      });
    async function staff(
      role: string,
      outletId?: string,
      status = 'active',
    ): Promise<StaffUserData> {
      const assignment = { propertyId: p, role, outletId };
      const u = await db.user.create({
        data: {
          name: role,
          status,
          propertyId: p,
          email: randomUUID() + '@example.invalid',
          roleAssignments: { create: assignment },
        },
      });
      return { id: u.id, name: role, roles: [assignment], email: u.email, propertyId: p };
    }
    const admin = await staff('group_admin'),
      lead = await staff('manager', o),
      waiter = await staff('waiter', o),
      runner = await staff('runner'),
      wrong = await staff('manager', other),
      off = await staff('cashier', o, 'suspended');
    const order = await db.order.create({
      data: {
        propertyId: p,
        outletId: o,
        number: randomUUID(),
        subtotalMinor: 100000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 100000,
        paymentMethod: 'manual_pos',
        status: 'completed',
        events: {
          create: { revision: 1, actorId: admin.id, actorType: 'staff', toStatus: 'completed' },
        },
      },
    });
    const history = (a: StaffUserData) =>
      personalOrders(db, a, p, historyQuery.parse({ day: 'all' }));
    const send = (
      actor: StaffUserData,
      id: string,
      change?: { staffId: string; reason: string; revision: number },
    ) =>
      orderAttribution(
        db,
        actor,
        p,
        transferInput.parse({
          orders: [{ id, version: change?.revision ?? 0, total: 100000 }],
          change: change && { staffId: change.staffId, reason: change.reason },
        }),
      );
    const relief = await staff('cashier');
    const choices = await send(admin, order.id);
    expect(choices.staff?.map((c) => c.id).sort()).toEqual([relief.id, waiter.id].sort());
    const transfer = { revision: 0, staffId: waiter.id, reason: 'Entered on behalf of waiter' };
    for (const actor of [
      wrong,
      waiter,
      { ...admin, lockedStation: true } as unknown as StaffUserData,
    ])
      await expect(send(actor, order.id, transfer)).rejects.toThrow();
    for (const staffId of [wrong.id, off.id, runner.id, admin.id, lead.id])
      await expect(send(lead, order.id, { ...transfer, staffId })).rejects.toThrow();
    expect((await history(admin)).total).toBe(1);
    await send(admin, order.id, transfer);
    await expect(send(lead, order.id, transfer)).rejects.toThrow(/changed/);
    expect((await history(admin)).total).toBe(0);
    expect((await history(waiter)).total).toBe(1);
    const shiftHistory = await personalOrders(db, waiter, p, historyQuery.parse({ day: 'shift' }));
    expect(await personalStats(db, waiter, p, { period: 'shift' })).toMatchObject({
      total: shiftHistory.total,
      shifts: shiftHistory.shifts,
    });
    expect(await personalStats(db, waiter, p, { period: 'day' })).toMatchObject({
      total: 1,
      pending: 1,
    });
    expect(
      (await allOrders(db, lead, p, historyQuery.parse({ day: 'all' }))).orders[0],
    ).toMatchObject({ staffName: 'waiter', originalName: 'group_admin', reassigned: true });
    const before = await db.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { events: true, attribution: true },
    });
    expect(before).toMatchObject({
      attribution: { version: 1, staffId: waiter.id },
      financialRevision: order.financialRevision,
      revision: order.revision,
      totalMinor: 100000,
      events: [{ actorId: admin.id }],
    });
    await send(lead, order.id, { ...transfer, revision: 1, staffId: relief.id });
    expect((await history(relief)).total).toBe(1);
    expect((await history(waiter)).total).toBe(0);
    expect(
      await db.auditLog.count({
        where: { propertyId: p, action: 'order.reassigned', targetId: order.id },
      }),
    ).toBe(2);
    const supervisor = async () => ({ ...runner, grants: await myTasks(db, runner) });
    await db.$executeRaw`INSERT INTO staff_page_grants(assignment_id,user_id,property_id,role,tasks) SELECT id,"userId","propertyId",role,ARRAY['breakfast.supervise'] FROM role_assignments WHERE "userId"=${runner.id}`;
    await expect(send(await supervisor(), order.id)).rejects.toThrow();
    const room = await db.room.create({ data: { propertyId: p, number: '105' } });
    const service = new BreakfastController(db, new PricingService(new ConfigService()));
    const day = '2038-11-21';
    const command = breakfastInput.parse({
      day,
      revision: 0,
      roomId: room.id,
      requestId: randomUUID(),
      action: 'recordPastService',
      amendHistory: true,
      reason: 'Delivery request',
      mode: 'delivery',
      method: 'manual_pos',
      quantity: 1,
      guests: ['Room 105'],
    });
    await expect(
      service.change(p, admin, { ...command, day: '2038-11-20', requestId: randomUUID() }),
    ).resolves.toMatchObject({ orderId: expect.any(String) });
    const delivery = await service.change(p, await supervisor(), command);
    await expect(send(await supervisor(), delivery.orderId!, transfer)).rejects.toThrow(
      /supervisor/,
    );
    await send(admin, delivery.orderId!, transfer);
    const list = await service.list(p, await supervisor(), day);
    expect(list.bills).toMatchObject([
      {
        staffName: 'waiter',
        originalName: 'runner',
        ownDelivery: true,
        due: 100000,
        assignmentVersion: 1,
      },
    ]);
    await db.$executeRaw`UPDATE staff_page_grants SET tasks=ARRAY['orders.assignTeam'] WHERE user_id=${runner.id}`;
    await expect(send(await supervisor(), order.id, { ...transfer, revision: 2 })).rejects.toThrow(
      /supervisor/,
    );
    await send(admin, order.id, { ...transfer, revision: 2 });
    const group = transferInput.parse({
      orders: [
        { id: order.id, version: 3, total: 100000 },
        { id: delivery.orderId!, version: 1, total: 100000 },
      ],
      change: { staffId: relief.id, reason: 'Shift change' },
    });
    expect(
      transferInput.safeParse({ ...group, orders: [group.orders[0], group.orders[0]] }).success,
    ).toBe(false);
    await expect(orderAttribution(db, wrong, p, group)).rejects.toThrow();
    await expect(orderAttribution(db, admin, randomUUID(), group)).rejects.toThrow();
    for (const mismatch of [{ version: 0 }, { total: 200000 }]) {
      const stale = { ...group, orders: [group.orders[0]!, { ...group.orders[1]!, ...mismatch }] };
      await expect(orderAttribution(db, admin, p, stale)).rejects.toThrow(/changed/);
      expect((await history(waiter)).total).toBe(2);
    }
    await expect(orderAttribution(db, admin, p, group)).resolves.toMatchObject({
      count: 2,
      unchanged: 0,
    });
    expect((await history(waiter)).total).toBe(0);
    expect((await history(relief)).total).toBe(2);
    const mixed = await db.order.create({
      data: {
        propertyId: p,
        outletId: other,
        number: randomUUID(),
        subtotalMinor: 0,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 0,
        paymentMethod: 'manual_pos',
        events: {
          create: { revision: 1, actorId: relief.id, actorType: 'staff', toStatus: 'placed' },
        },
      },
    });
    const cross = {
      orders: [
        { id: order.id, version: 4, total: 100000 },
        { id: mixed.id, version: 0, total: 0 },
      ],
    };
    await expect(orderAttribution(db, lead, p, cross)).rejects.toThrow();
    await expect(
      orderAttribution(db, admin, p, {
        ...cross,
        change: { staffId: waiter.id, reason: 'Change' },
      }),
    ).rejects.toThrow();
    const cover = await staff('front_desk');
    expect((await orderAttribution(db, admin, p, cross)).staff?.map((c) => c.id)).toEqual([
      cover.id,
    ]);
    await expect(
      orderAttribution(db, admin, p, { ...cross, change: { staffId: cover.id, reason: 'Cover' } }),
    ).resolves.toMatchObject({ count: 2, unchanged: 0 });
    expect((await history(cover)).total).toBe(2);
    await db.$executeRaw`DELETE FROM staff_page_grants WHERE user_id=${runner.id}`;
    await expect(send(await supervisor(), order.id)).rejects.toThrow();
  } finally {
    await db.$executeRaw`DELETE FROM breakfast_register WHERE "propertyId"=${p}`;
    await db.$executeRaw`DELETE FROM breakfast_actions WHERE "propertyId"=${p}`;
    await db.orderEvent.deleteMany({ where: { order: { propertyId: p } } });
    await db.orderItem.deleteMany({ where: { order: { propertyId: p } } });
    await db.order.deleteMany({ where: { propertyId: p } });
    await db.room.deleteMany({ where: { propertyId: p } });
    await db.outletMenuItem.deleteMany({ where: { outlet: { propertyId: p } } });
    await db.menuItem.deleteMany({ where: { propertyId: p } });
    await db.roleAssignment.deleteMany({ where: { propertyId: p } });
    await db.user.deleteMany({ where: { propertyId: p } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
}, 60000);

it('shows both sides of midnight, excludes the previous duty and respects outlet access', async () => {
  const db = new PrismaClient();
  try {
    const { id: propertyId } = await db.property.create({
      data: { name: 'Overnight test', timeZone: 'Africa/Lagos' },
    });
    const { id: outletId } = await db.outlet.create({
      data: { propertyId, type: 'bar', nameI18n: { en: 'Pool' } },
    });
    const { id } = await db.user.create({
      data: {
        propertyId,
        email: randomUUID() + '@example.invalid',
        name: 'Tester',
        roleAssignments: { create: { propertyId, role: 'waiter', outletId } },
      },
    });
    const actor = {
      propertyId,
      id,
      name: 'Tester',
      email: 'staff@example.invalid',
      roles: [{ role: 'waiter', propertyId, outletId }],
    };
    const now = new Date('2026-12-28T03:00:00Z');
    await db.staffShift.create({
      data: {
        propertyId,
        outletId,
        userId: id,
        role: 'waiter',
        origin: 'staff_login',
        createdBy: id,
        startsAt: new Date('2026-12-27T07:00:00Z'),
        endsAt: new Date('2026-12-28T10:00:00Z'),
      },
    });
    for (const stamp of ['2026-12-27T06:59:59Z', '2026-12-27T07:00:00Z', '2026-12-28T01:45:00Z']) {
      await db.order.create({
        data: {
          propertyId,
          outletId,
          number: randomUUID(),
          placedAt: new Date(stamp),
          paymentMethod: 'manual_pos',
          subtotalMinor: 100,
          totalMinor: 100,
          taxMinor: 0,
          serviceChargeMinor: 0,
          status: 'completed',
          events: {
            create: { actorType: 'staff', actorId: id, revision: 1, toStatus: 'completed' },
          },
        },
      });
    }
    const timed = historyQuery.parse({
      day: '2026-12-27',
      through: '2026-12-28',
      fromTime: '08:00',
      untilTime: '02:45',
    });
    expect(await personalOrders(db, actor, propertyId, timed, now)).toMatchObject({ total: 1 });
    expect(
      await personalOrders(db, actor, propertyId, { ...timed, untilTime: '02:46' }, now),
    ).toMatchObject({ total: 2 });
    const last = (time: Date) =>
      personalOrders(db, actor, propertyId, historyQuery.parse({ day: 'last_shift' }), time);
    expect(await last(now)).toMatchObject({ total: 0, shifts: [] });
    expect(await last(new Date('2026-12-28T10:00:00Z'))).toMatchObject({
      total: 2,
      shifts: [{ kind: 'previous', outletId }],
    });
    expect(await last(new Date('2027-01-15T10:00:00Z'))).toMatchObject({ total: 2 });
    expect(await personalStats(db, actor, propertyId, { period: 'shift' }, now)).toMatchObject({
      total: 2,
      fulfilled: 2,
      shifts: [{ kind: 'current', outletId }],
    });
    expect(await personalStats(db, actor, propertyId, { period: 'day' }, now)).toMatchObject({
      total: 1,
    });
    await expect(
      personalStats(db, actor, propertyId, { period: 'shift', outletId: randomUUID() }, now),
    ).rejects.toThrow();
    const register = new SummaryController(db);
    const custom = {
      mode: 'mine' as const,
      site: outletId,
      start: '2020-01-01',
      end: '2020-01-02',
      fromTime: '22:15',
      untilTime: '08:00',
      print: '1' as const,
    };
    for (const issue of [undefined, 'print', 'pdf', 'xlsx'] as const) {
      expect(await register.read(actor, { ...custom, issue })).toMatchObject({
        timed: true,
        from: new Date('2020-01-01T21:15Z'),
        to: new Date('2020-01-02T07:00Z'),
      });
    }
    await expect(register.read(actor, { ...custom, end: custom.start })).rejects.toThrow();
    await expect(register.read(actor, { ...custom, lastShift: 'latest' })).rejects.toThrow();
    const request = {
      mode: 'mine' as const,
      site: outletId,
      lastShift: 'latest',
      print: '1' as const,
    };
    const ended = new Date('2027-01-15T10:00:00Z');
    expect(
      await personalStats(db, actor, propertyId, { period: 'last_shift' }, ended),
    ).toMatchObject({ total: 2 });
    const duty = await db.staffShift.findFirstOrThrow({ where: { userId: id } });
    // Move the fixture into the past so server time cannot affect the report.
    const end = new Date(Date.now() - 86400000);
    const delta = end.getTime() - duty.endsAt.getTime();
    const start = new Date(+duty.startsAt + delta);
    await db.staffShift.update({ where: { id: duty.id }, data: { startsAt: start, endsAt: end } });
    for (const row of await db.order.findMany({ where: { propertyId } }))
      await db.order.update({
        where: { id: row.id },
        data: { placedAt: new Date(+row.placedAt + delta) },
      });
    const boundary = await db.order.findFirstOrThrow({
      where: { propertyId },
      orderBy: { placedAt: 'asc' },
    });
    await db.order.update({ where: { id: boundary.id }, data: { placedAt: end } });
    const expected = {
      lastShiftId: duty.id,
      timed: true,
      from: start,
      to: end,
      totals: { orders: 2 },
    };
    expect(await register.read(actor, request)).toMatchObject(expected);
    for (const variant of [
      'full',
      'main',
      'orders',
      'payments',
      'items',
      'unsold',
      'pending',
    ] as const) {
      expect(
        await register.read(actor, {
          ...request,
          mode: 'mine_all',
          lastShift: duty.id,
          issue: 'print',
          variant,
        }),
      ).toMatchObject(expected);
    }
    await expect(register.read(actor, { ...request, lastShift: randomUUID() })).rejects.toThrow();
    await expect(register.read(actor, { ...request, mode: 'hotel' })).rejects.toThrow();
    await expect(register.read(actor, { ...request, start: '2026-12-28' })).rejects.toThrow();
    await expect(register.read({ ...actor, id: randomUUID() }, request)).rejects.toThrow();
    const runner = { ...actor, roles: [{ propertyId, role: 'runner' }] };
    expect(await personalStats(db, runner, propertyId, { period: 'shift' }, now)).toMatchObject({
      kind: 'service',
      shifts: [{ outletId }],
    });
  } finally {
    await db.$disconnect();
  }
});
