import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { summary, SummaryController, outletSelect } from './pos-summary.js';

it('selects only the start morning for overnight shift sales and keeps genuine collections and range totals', async () => {
  const db = new PrismaClient();
  try {
    const { id: p } = await db.property.create({
      data: { name: 'Breakfast shift test', timeZone: 'Africa/Lagos' },
    });
    const room = await db.room.create({ data: { propertyId: p, number: '101' } });
    const site = await db.outlet.create({
      data: { propertyId: p, nameI18n: { en: 'Restaurant' }, type: 'in_room_dining' },
      select: outletSelect,
    });
    const user = await db.user.create({
      data: { propertyId: p, name: 'Server', email: randomUUID() + '@example.invalid' },
    });
    const actor = { ...user, propertyId: p, roles: [{ role: 'manager', propertyId: p }] };
    const product = await db.menuItem.create({
      data: {
        propertyId: p,
        sku: randomUUID(),
        baseNameI18n: { en: 'Food' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
        outletMenuItems: { create: { outletId: site.id, priceMinor: 1000, currency: 'NGN' } },
      },
      include: { outletMenuItems: true },
    });
    const start = new Date('2025-12-29T23:30Z'),
      end = new Date('2025-12-31T10:00Z');
    const shift = await db.staffShift.create({
      data: {
        propertyId: p,
        userId: user.id,
        role: 'cashier',
        origin: 'staff_login',
        createdBy: user.id,
        startsAt: start,
        endsAt: end,
      },
    });
    const add = async (name: string, at: string, price: number, day?: string) => {
      const order = await db.order.create({
        data: {
          propertyId: p,
          outletId: site.id,
          number: randomUUID(),
          placedAt: new Date(at),
          status: 'completed',
          currency: 'NGN',
          paymentMethod: 'manual_pos',
          subtotalMinor: price,
          taxMinor: 50,
          serviceChargeMinor: 0,
          totalMinor: price,
          idempotencyKey: randomUUID(),
          events: {
            create: { revision: 1, toStatus: 'completed', actorType: 'staff', actorId: user.id },
          },
          items: {
            create: {
              outletMenuItemId: product.outletMenuItems[0]!.id,
              menuItemSnapshot: { name },
              quantity: 1,
              unitPriceMinor: price,
              linePriceMinor: price,
              status: 'delivered',
            },
          },
        },
      });
      if (day) {
        await db.$executeRaw`insert into breakfast_register ("propertyId","roomId","serviceDate",revision,entries,"updatedBy") values(${p},${room.id},${day}::date,1,'[]',${user.id}) on conflict do nothing`;
        await db.$executeRaw`insert into breakfast_actions ("propertyId","roomId","serviceDate","orderId","actorId","requestId",fingerprint) values(${p},${room.id},${day}::date,${order.id},${user.id},${randomUUID()},'test')`;
      }
      return order;
    };
    const first = await add('Breakfast 30', '2025-12-30T12:00Z', 1000, '2025-12-30');
    // Recorded after midnight for the first service day.
    const late = await add('Extra 30', '2025-12-30T23:10Z', 500, '2025-12-30');
    const next = await add('Breakfast 31', '2025-12-31T08:30Z', 4000, '2025-12-31');
    const regular = await add('Tea', '2025-12-31T09:00Z', 2000);
    await db.payment.create({
      data: {
        provider: 'hotel_manual',
        method: 'manual_pos',
        orderId: next.id,
        paidAt: next.placedAt,
        capturedAt: next.placedAt,
        amountMinor: 4000,
        currency: 'NGN',
        status: 'captured',
        idempotencyKey: randomUUID(),
      },
    });
    const report = await summary(db, [site], {
      start,
      end,
      staffShiftId: shift.id,
      scope: 'mine',
      operator: user.id,
      timed: true,
    });
    expect(report.daily).toMatchObject({ breakfastDate: '2025-12-30', breakfast: 1500 });
    expect(report.totals).toMatchObject({ orders: 3, sales: 3500, vat: 150, outstanding: 3500 });
    expect(report.bills.map((b) => b.number)).toEqual([first.number, late.number, regular.number]);
    expect(report.items.map((i) => i.name)).toEqual(['Breakfast 30', 'Extra 30', 'Tea']);
    const rooms = await db.outlet.create({
      data: { propertyId: p, nameI18n: { en: 'Rooms' }, type: 'in_room_dining' },
      select: outletSelect,
    });
    await db.order.update({ where: { id: first.id }, data: { outletId: rooms.id } });
    const excluded = await summary(db, [site], {
      start,
      end,
      scope: 'mine',
      operator: user.id,
      staffShiftId: shift.id,
    });
    expect(excluded.daily.breakfast).toBe(500);
    const controller = new SummaryController(db);
    const limited = { ...actor, roles: [{ role: 'cashier', propertyId: p, outletId: site.id }] };
    const own = (await controller.read(limited, {
      site: site.id,
      mode: 'mine',
      reporting: '1',
      start: '2025-12-30',
    })) as typeof report;
    expect(own.daily.breakfast).toBe(1500);
    expect(own.totals.sales).toBe(3500);
    const stranger = await summary(db, [site], {
      start,
      end,
      operator: randomUUID(),
      scope: 'mine',
      breakfastSites: [site.id],
    });
    expect(stranger.daily.breakfast).toBe(0);
    for (const params of [
      { reporting: '1', start: '2025-12-30' },
      { lastShift: shift.id },
    ] as const) {
      const duty = (await controller.read(actor, {
        site: site.id,
        mode: 'mine',
        ...params,
      })) as typeof report;
      expect(duty.daily).toMatchObject({ breakfast: 1500, breakfastDate: '2025-12-30' });
      expect(duty.totals.sales).toBe(3500);
    }
    const timed = (await controller.read(actor, {
      site: site.id,
      mode: 'outlet',
      start: '2025-12-30',
      startTime: '12:00',
      endTime: '11:00',
    })) as typeof report;
    expect(timed.daily).toMatchObject({ breakfast: 1500, breakfastDate: '2025-12-30' });
    expect(timed.totals).toMatchObject({ sales: 3500, terminal: 4000 });
    const second = await summary(db, [site], {
      start: new Date('2025-12-31T07:00Z'),
      end,
      scope: 'shift',
    });
    expect(second.daily).toMatchObject({ breakfast: 4000, breakfastDate: '2025-12-31' });
    const noBreakfast = await summary(db, [site], {
      start: new Date('2025-12-31T09:00Z'),
      end,
      scope: 'shift',
    });
    expect(noBreakfast.daily.breakfast).toBe(0);
    const range = await summary(db, [site, rooms], { start, end, scope: 'hotel', timed: true });
    expect(range.daily.breakfast).toBe(5500);
    expect(range.daily).not.toHaveProperty('breakfastDate');
    expect(range.totals.sales).toBe(7500);
  } finally {
    await db.$disconnect();
  }
});
