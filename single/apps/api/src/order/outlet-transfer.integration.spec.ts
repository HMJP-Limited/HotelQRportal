import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { routeItems } from '../manager/pos-operations.js';
import { moveOutlet } from './outlet-transfer.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

it('transfers an unpaid room order once and requires active management at both outlets', async () => {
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
      local = await make('front_desk', a),
      inactive = await make('waiter', undefined, 'disabled');

    const room = await db.room.create({ data: { propertyId: p, number: '301' } });
    const item = randomUUID();
    await db.menuItem.create({
      data: {
        id: item,
        propertyId: p,
        sku: item,
        baseNameI18n: { en: 'Tea' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const bind = (outletId: string) =>
      db.outletMenuItem.create({
        data: { outletId, menuItemId: item, priceMinor: 50000, currency: 'NGN' },
      });
    const original = await bind(a);
    const o = await db.order.create({
      data: {
        propertyId: p,
        outletId: a,
        roomId: room.id,
        number: randomUUID(),
        paymentMethod: 'manual_pos',
        subtotalMinor: 50000,
        totalMinor: 60000,
        taxMinor: 0,
        serviceChargeMinor: 10000,
        events: {
          create: { revision: 1, actorType: 'staff', actorId: src.id, toStatus: 'placed' },
        },
        items: {
          create: {
            outletMenuItemId: original.id,
            menuItemSnapshot: { name: 'Tea', menuSection: 'food' },
            quantity: 1,
            unitPriceMinor: 50000,
            linePriceMinor: 50000,
          },
        },
      },
    });
    const request = {
      id: o.id,
      source: a,
      destination: b,
      change: {
        staffId: dest.id,
        reason: 'Wrong ordering outlet',
        revision: o.revision,
        total: 60000,
        assignment: 0,
      },
    };
    const move = (actor: StaffUserData) => moveOutlet(db, actor, p, request);
    for (const who of [manager, local, src, inactive])
      await expect(move(who)).rejects.toMatchObject({ status: 403 });
    await expect(move(owner)).rejects.toThrow(/unavailable/);
    const target = await bind(b);
    const admin = await make('property_admin');
    await expect(moveOutlet(db, admin, p, { id: o.id, source: a })).resolves.toMatchObject({
      outlets: [{ id: b }],
    });
    await expect(
      moveOutlet(db, admin, randomUUID(), { id: o.id, source: a }),
    ).rejects.toMatchObject({ status: 403 });
    await db.roleAssignment.create({
      data: { userId: manager.id, propertyId: p, role: 'manager', outletId: b },
    });
    await expect(
      moveOutlet(db, manager, p, { id: o.id, source: a, destination: b }),
    ).resolves.toMatchObject({ total: 60000 });

    await expect(
      moveOutlet(db, owner, p, { ...request, change: { ...request.change, staffId: inactive.id } }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      moveOutlet(db, owner, p, { ...request, change: { ...request.change, revision: 9 } }),
    ).rejects.toMatchObject({ status: 409 });
    const policy = {
      enabled: true,
      rules: [
        { source: a, food: b, drinks: a, autoPrint: false },
        { source: b, food: b, drinks: a, autoPrint: false },
      ],
    };
    await db.$executeRaw`insert into pos_options(property_id,area,settings,revision) values(${p},'routing',${JSON.stringify(policy)}::jsonb,1)`;
    await db.$transaction((tx) => routeItems(tx, o.id, undefined, src.id));
    expect(await db.$queryRaw`select destination from split_sales where order_id=${o.id}`).toEqual([
      { destination: b },
    ]);
    await db.$executeRaw`update prep_tickets set print_state='printed' where order_id=${o.id}`;
    await expect(move(owner)).rejects.toThrow(/kitchen ticket/);
    await db.$executeRaw`update prep_tickets set print_state='pending' where order_id=${o.id}`;
    const outcomes = await Promise.allSettled([move(owner), move(owner)]);
    if (outcomes.every((o) => o.status === 'rejected')) throw outcomes[0]!.reason;
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.$queryRaw`select source from prep_orders where order_id=${o.id}`).toEqual([
      { source: b },
    ]);
    expect(await db.$queryRaw`select id from split_sales where order_id=${o.id}`).toHaveLength(0);
    expect(await db.$queryRaw`select id from prep_tickets where order_id=${o.id}`).toHaveLength(0);
    const result = await db.order.findUniqueOrThrow({
      where: { id: o.id },
      include: { items: true, attribution: true },
    });
    expect(result).toMatchObject({
      outletId: b,
      number: o.number,
      dailyNumber: o.dailyNumber,
      roomId: o.roomId,
      totalMinor: 60000,
      serviceChargeMinor: 10000,
      attribution: { staffId: dest.id },
      items: [{ outletMenuItemId: target.id }],
    });
    expect(
      await db.auditLog.count({ where: { propertyId: p, action: 'order.outlet_transferred' } }),
    ).toBe(1);
    await db.order.update({ where: { id: o.id }, data: { status: 'accepted' } });
    await expect(moveOutlet(db, owner, p, { id: o.id, source: b })).rejects.toMatchObject({
      status: 409,
    });
    await db.order.update({ where: { id: o.id }, data: { status: 'placed' } });
    const payment = await db.payment.create({
      data: {
        orderId: o.id,
        method: 'manual_pos',
        provider: 'manual',
        status: 'captured',
        amountMinor: 10000,
        idempotencyKey: randomUUID(),
      },
    });
    const back = {
      id: o.id,
      source: b,
      destination: a,
      change: { ...request.change, revision: result.revision, assignment: 1 },
    };
    await expect(moveOutlet(db, manager, p, back)).rejects.toThrow(/unpaid/);
    await db.payment.update({ where: { id: payment.id }, data: { amountMinor: 60000 } });
    await expect(moveOutlet(db, admin, p, back)).rejects.toThrow(/unpaid/);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).outletId).toBe(b);
  } finally {
    await db.$disconnect();
  }
});
