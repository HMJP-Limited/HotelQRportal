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
  } finally {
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
