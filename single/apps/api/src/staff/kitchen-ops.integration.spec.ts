import { dailyKitchen } from './kitchen-report.js';
import { randomUUID as uuid } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { kitchenDesk, kitchenWrite, kitchenTime, kitchenStage } from './kitchen-ops.js';
it('orders handover events without overriding cancellation and measures prep targets', () => {
  expect(kitchenStage('cancelled', [{ action: 'deliver' }])).toBe('cancelled');
  expect(kitchenStage('ready', [{ action: 'collect' }])).toBe('collected');
  expect(kitchenTime(new Date(0), new Date(240000), 5).level).toBe('Due soon');
  expect(kitchenTime(new Date(0), new Date(300000), 5).level).toBe('Overdue');
});
it('isolates stations, assigns chefs, prevents duplicate collection and keeps sales unchanged', async () => {
  const db = new PrismaClient();
  try {
    const propertyId = uuid(),
      outletId = uuid();
    await db.property.create({
      data: { id: propertyId, name: 'QA test kitchen', timeZone: 'Africa/Lagos' },
    });
    await db.outlet.create({
      data: { id: outletId, propertyId, nameI18n: { en: 'Kitchen' }, type: 'restaurant' },
    });
    async function user(role: string) {
      const u = { id: uuid(), email: uuid() + '@qa.invalid', name: role, propertyId };
      await db.user.create({
        data: { ...u, roleAssignments: { create: { propertyId, role, outletId } } },
      });
      return { ...u, roles: [{ role, propertyId, outletId }] };
    }
    const chef = await user('kitchen'),
      lead = await user('manager');
    const item = await db.menuItem.create({
      data: {
        propertyId,
        sku: 'BEANS',
        baseNameI18n: { en: 'Beans' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const binding = await db.outletMenuItem.create({
      data: { outletId, menuItemId: item.id, priceMinor: 2000, kitchenStation: 'hot' },
    });
    const o = await db.order.create({
      data: {
        propertyId,
        outletId,
        number: uuid(),
        status: 'accepted',
        acceptedAt: new Date(),
        subtotalMinor: 2000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 2000,
        paymentMethod: 'cash',
        items: {
          create: {
            outletMenuItemId: binding.id,
            quantity: 1,
            linePriceMinor: 2000,
            unitPriceMinor: 2000,
            menuItemSnapshot: { name: 'Beans' },
          },
        },
      },
    });
    const desk = (view = 'live', lock?: string) => kitchenDesk(db, outletId, lead, lock, { view });
    const command = (action: string, actor = chef, options = {}) =>
      kitchenWrite(db, outletId, actor, undefined, {
        request: uuid(),
        subject: o.id,
        action,
        note: 'verified test',
        ...options,
      });
    expect((await desk('live', 'cold')).rows.length).toBe(0);
    expect((await desk()).rows).toHaveLength(1);
    await expect(
      command('profile', chef, { subject: lead.id, duty: 'Chef', permissions: ['review'] }),
    ).rejects.toThrow();
    await command('profile', lead, {
      subject: chef.id,
      duty: 'Chef',
      permissions: ['claim', 'handoff'],
    });
    expect((await desk()).rows[0]).toMatchObject({ amounts: { total: 2000, due: 2000 } });
    const breakfast = { subject: 'new', value: 12, note: 'Pancakes' };
    await command('breakfast', chef, breakfast);
    const food = ((await desk('breakfast')) as unknown as { food: { id: string }[] }).food;
    expect(food).toMatchObject([{ detail: { value: 12, note: 'Pancakes' } }]);
    await expect(command('breakfast', chef, breakfast)).rejects.toThrow();
    await command('breakfast', chef, { ...breakfast, value: 0, subject: food[0]!.id });
    expect(await desk('breakfast')).toMatchObject({ food: [{ detail: { value: 0 } }] });
    const report = await dailyKitchen(db, outletId, undefined, {});
    expect(report).toMatchObject({
      transactions: [{ total: 2000, due: 2000, lines: [{ name: 'Beans', total: 2000 }] }],
      breakfast: { charges: [], available: [{ dish: 'Pancakes', qty: 0 }] },
    });
    const room = await db.room.create({ data: { propertyId, number: '101' } });
    await db.$executeRaw`insert into breakfast_register ("propertyId","roomId","serviceDate",revision,entries,"updatedBy") values(${propertyId},${room.id},${report.day}::date,1,'[{"meal":"Beans","status":"served"}]',${chef.id})`;
    await db.$executeRaw`insert into breakfast_actions ("propertyId","roomId","serviceDate","orderId","actorId","requestId",fingerprint) values(${propertyId},${room.id},${report.day}::date,${o.id},${chef.id},${uuid()},'test')`;
    expect((await dailyKitchen(db, outletId, undefined, {})).breakfast).toMatchObject({
      meals: [{ meal: 'Beans', qty: 1 }],
      charges: [{ total: 2000, due: 2000 }],
    });
    expect((await dailyKitchen(db, outletId, 'cold', {})).breakfast).toBeNull();
    const cashier = await user('cashier');
    const base = {
      origin: 'staff_login',
      propertyId,
      outletId,
      createdBy: lead.id,
      role: 'cashier',
      userId: cashier.id,
      startsAt: o.placedAt,
      endsAt: new Date(+o.placedAt + 3600000),
    };
    const shift = await db.staffShift.create({ data: base });
    const cancelled = await db.staffShift.create({ data: { ...base, status: 'cancelled' } });
    await db.staffShift.create({
      data: {
        ...base,
        role: 'kitchen',
        userId: chef.id,
        startsAt: new Date(+o.placedAt - 3600000),
        endsAt: o.placedAt,
      },
    });
    const options = await dailyKitchen(db, outletId, undefined, { periods: '1' }, chef);
    expect(options.staffShifts?.map((s) => s.id)).toEqual([shift.id]);
    const asStaff = await dailyKitchen(
      db,
      outletId,
      undefined,
      { period: 'staff', shiftId: shift.id },
      chef,
    );
    expect(asStaff.from).toEqual(o.placedAt);
    expect(asStaff.transactions).toHaveLength(1);
    expect(asStaff.breakfast?.charges).toHaveLength(1);
    const previous = await dailyKitchen(db, outletId, undefined, { period: 'last_shift' }, chef);
    expect(previous.transactions).toHaveLength(0);
    expect(previous.breakfast?.charges).toHaveLength(0);
    await expect(
      dailyKitchen(db, outletId, undefined, { period: 'staff', shiftId: cancelled.id }, chef),
    ).rejects.toThrow(/available/);
    await expect(
      dailyKitchen(db, outletId, undefined, { day: '2026-12-01', through: '2026-11-30' }, chef),
    ).rejects.toThrow();
    await db.staffShift.create({ data: { ...base, role: 'kitchen', userId: chef.id } });
    expect(
      (await dailyKitchen(db, outletId, undefined, { period: 'shift' }, chef)).transactions,
    ).toHaveLength(1);

    await command('claim');
    await expect(command('claim')).rejects.toThrow();
    await command('target', lead, { subject: 'sku/BEANS', value: 12 });
    await command('issue');
    await command('resolve', lead);
    expect((await desk('history')).rows[0]).toMatchObject({ minutes: 12, chef: 'kitchen' });
    await expect(command('collect', chef, { user: lead.id })).rejects.toThrow();
    await db.orderItem.updateMany({ where: { orderId: o.id }, data: { quantity: 2 } });
    await db.order.update({ where: { id: o.id }, data: { status: 'ready', readyAt: new Date() } });
    await command('collect', chef, { user: lead.id });
    await expect(command('collect', chef, { user: lead.id })).rejects.toThrow();
    await command('deliver');
    expect((await desk()).rows[0]).toMatchObject({ stage: 'delivered' });
    expect(await db.order.findUnique({ where: { id: o.id } })).toMatchObject({
      status: 'ready',
      totalMinor: 2000,
    });
    await db.order.update({ where: { id: o.id }, data: { status: 'cancelled' } });
    expect(
      await db.$queryRaw`select action from kitchen_log where site=${outletId} and action in ('amend','cancel')`,
    ).toHaveLength(2);
    const notices = await desk('prints');
    if (!('notices' in notices)) throw Error('no notices');
    const changes = notices.notices as { id: string }[];
    expect(changes).toHaveLength(2);
    const subject = changes[0]!.id;
    await command('printing', chef, { subject });
    await expect(command('printing', chef, { subject })).rejects.toThrow();
    await command('printed', chef, { subject });
    await expect(command('retry', lead, { subject })).rejects.toThrow();
    await expect(desk('stores', 'cold')).rejects.toThrow();
    expect(await desk('stores')).toHaveProperty('stock');
    const balance = await db.stockBalance.upsert({
      where: { menuItemId_locationKey: { menuItemId: item.id, locationKey: outletId } },
      create: { propertyId, menuItemId: item.id, locationKey: outletId, onHand: 10 },
      update: { onHand: 10 },
    });
    await expect(
      command('count', chef, { subject: item.id, note: 'Opening', value: 8 }),
    ).rejects.toThrow();
    await command('count', lead, { subject: item.id, note: 'Closing', value: 8 });
    expect(await desk('stores')).toMatchObject({
      counts: [{ detail: { expected: 10, value: 8, variance: -2 } }],
    });
    expect((await db.stockBalance.findUniqueOrThrow({ where: { id: balance.id } })).onHand).toBe(
      10,
    );
    const transfer = (destination: string) =>
      kitchenWrite(db, outletId, lead, undefined, {
        request: uuid(),
        action: 'Transfer',
        values: {
          item: item.id,
          source: 'shared',
          destination,
          qty: '3',
          note: 'Beans for lunch production',
        },
      });
    await expect(transfer(uuid())).rejects.toThrow();
    await db.menuItem.update({ where: { id: item.id }, data: { stockTracked: true } });
    await transfer(outletId);
    expect(await desk('stores')).toMatchObject({ documents: [{ kind: 'Transfer', qty: '3' }] });
    await command('handover', chef, { scope: { view: 'history' } });
    await expect(command('sign', lead, { scope: { view: 'history' } })).rejects.toThrow();
  } finally {
    await db.$disconnect();
  }
});
