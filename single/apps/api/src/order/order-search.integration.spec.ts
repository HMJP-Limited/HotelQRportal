import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { historyQuery, personalOrders } from './assisted-history.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';

it('finds purchased items and labels before pagination, within staff and outlet scope', async () => {
  const db = new PrismaClient(),
    p = randomUUID(),
    site = randomUUID(),
    item = randomUUID(),
    other = randomUUID();
  const user = {
    id: randomUUID(),
    name: 'Test',
    email: 'test@example.invalid',
    propertyId: p,
    roles: [
      { role: 'cashier', propertyId: p, outletId: site },
      { role: 'waiter', propertyId: p, outletId: site },
    ],
  };
  const till = new ManualPaymentsController(db);
  try {
    await db.property.create({ data: { id: p, name: 'Search QA' } });
    await db.menuItem.create({
      data: {
        id: item,
        propertyId: p,
        sku: item,
        baseNameI18n: { en: 'Renamed' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    await db.outlet.create({
      data: { id: site, propertyId: p, type: 'restaurant', nameI18n: { en: 'Test Restaurant' } },
    });
    await db.outletMenuItem.create({
      data: { id: site, outletId: site, menuItemId: item, priceMinor: 50000, currency: 'NGN' },
    });
    for (let i = 0; i < 23; i++)
      await db.order.create({
        data: {
          propertyId: p,
          outletId: site,
          number: randomUUID(),
          dailyNumber: String(i + 1).padStart(4, '0'),
          paymentMethod: 'manual_pos',
          subtotalMinor: 50000,
          totalMinor: 50000,
          taxMinor: 0,
          serviceChargeMinor: 0,
          events: {
            create: {
              revision: 1,
              actorType: 'staff',
              actorId: i === 1 ? other : user.id,
              toStatus: 'placed',
            },
          },
          items: {
            create: {
              outletMenuItemId: site,
              menuItemSnapshot: { name: i < 2 ? 'Jollof Rice' : 'Tea' },
              quantity: 1,
              unitPriceMinor: 50000,
              linePriceMinor: 50000,
            },
          },
        },
      });
    const find = (q: string) => personalOrders(db, user, p, historyQuery.parse({ day: 'all', q }));
    const page = (number: number, pageSize: number) =>
      personalOrders(db, user, p, historyQuery.parse({ day: 'all', page: number, pageSize }));
    const pages = await Promise.all([page(1, 10), page(2, 10), page(3, 10)]);
    expect(pages.map((result) => result.orders.length)).toEqual([10, 10, 2]);
    expect(pages.every((result) => result.total === 22 && result.pageSize === 10)).toBe(true);
    const all = await page(1, 50);
    expect(pages.flatMap((result) => result.orders.map((order) => order.id))).toEqual(
      all.orders.map((order) => order.id),
    );
    expect(
      all.orders.every((order) => order.paymentState === 'pending' && !!order.dailyNumber),
    ).toBe(true);
    expect(historyQuery.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(historyQuery.safeParse({ pageSize: 0 }).success).toBe(false);

    expect((await find('pending')).total).toBe(22);
    expect((await find('paid')).total).toBe(0);
    expect((await find('JoLLof ri')).orders.map((o) => o.dailyNumber)).toEqual(['0001']);
    expect((await find('Record ID: 0001')).total).toBe(1);
    expect((await find('%')).total).toBe(0);
    expect((await find('Renamed')).total).toBe(0);
    expect((await find('Test Restaurant')).total).toBe(22);
    expect(await till.list(site, user, 'jollof rice')).toHaveLength(2);
    expect(await till.list(site, user, 'split')).toHaveLength(0);
    expect(await till.list(site, user, 'breakfast')).toHaveLength(0);
    expect(
      await till.list(
        site,
        { ...user, roles: [{ role: 'cashier', propertyId: p, outletId: other }] },
        'jollof',
      ),
    ).toHaveLength(0);
    const [paid, partial, free, cancelled] = all.orders;
    await db.payment.createMany({
      data: [
        { orderId: paid.id, amountMinor: 50000 },
        { orderId: partial.id, amountMinor: 20000 },
      ].map((row) => ({
        ...row,
        provider: 'hotel_manual',
        method: 'manual_pos',
        status: 'captured',
        idempotencyKey: randomUUID(),
      })),
    });
    await db.order.update({ where: { id: free.id }, data: { totalMinor: 0, subtotalMinor: 0 } });
    await db.order.update({ where: { id: cancelled.id }, data: { status: 'cancelled' } });
    await db.orderItem.updateMany({
      where: { orderId: partial.id },
      data: { menuItemSnapshot: { name: 'Paid tasting menu' } },
    });
    await db.orderItem.updateMany({
      where: { orderId: paid.id },
      data: { menuItemSnapshot: { name: 'Pending blend tea' } },
    });
    expect((await find('paid')).orders).toMatchObject([{ id: paid.id, paymentState: 'paid' }]);
    expect((await find('PAID ORDERS')).orders.map((row) => row.id)).toEqual([paid.id]);
    const pending = await find('  PENDING PAYMENTS  ');
    expect(pending.total).toBe(19);
    expect(pending.orders.some((row) => row.id === partial.id)).toBe(true);
    expect(pending.orders.some((row) => row.id === paid.id)).toBe(false);

    expect((await find('partially paid')).orders).toMatchObject([
      { id: partial.id, paymentState: 'partial', dueMinor: 30000 },
    ]);
    expect((await find('no charge')).orders).toMatchObject([
      { id: free.id, paymentState: 'no_charge' },
    ]);
    expect((await find('cancelled')).orders).toMatchObject([
      { id: cancelled.id, paymentState: null },
    ]);
    expect((await find('pending payment')).total).toBe(19);
    expect((await find('constructor')).total).toBe(0);
  } finally {
    await db.payment.deleteMany({ where: { order: { propertyId: p } } });
    await db.orderItem.deleteMany({ where: { order: { propertyId: p } } });
    await db.orderEvent.deleteMany({ where: { order: { propertyId: p } } });
    await db.order.deleteMany({ where: { propertyId: p } });
    await db.outletMenuItem.deleteMany({ where: { outletId: site } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.menuItem.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
