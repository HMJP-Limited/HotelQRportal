import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import {
  allOrders,
  assistedOrderChanges,
  historyQuery,
  personalOrders,
  tillOrders,
} from './assisted-history.js';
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
    // Rename only the product. The order-time cost fields must be retained.
    for (const [order, name] of [
      [partial, 'Paid tasting menu'],
      [paid, 'Pending blend tea'],
    ] as const) {
      await db.$executeRaw`UPDATE order_items SET "menuItemSnapshot" =
        jsonb_set("menuItemSnapshot", '{name}', to_jsonb(${name}::text)) WHERE "orderId"=${order.id}`;
    }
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

    const [executive, discounted, edited] = all.orders.slice(4);
    const manager = {
      ...user,
      roles: [...user.roles, { role: 'manager', propertyId: p, outletId: site }],
    };
    await db.user.create({
      data: { id: user.id, propertyId: p, email: user.id + '@example.invalid', name: 'QA Cashier' },
    });
    await db.order.update({
      where: { id: executive.id },
      data: { paymentMethod: 'owner_internal' },
    });
    const discount = await db.managerActionRequest.create({
      data: {
        propertyId: p,
        orderId: discounted.id,
        action: 'discount',
        status: 'completed',
        amountMinor: 10000,
        reason: 'Supervisor discount',
        requestedBy: user.id,
        idempotencyKey: randomUUID(),
      },
    });
    const before = await db.orderItem.findFirstOrThrow({ where: { orderId: edited.id } });
    const oldLine = {
      id: before.id,
      quantity: 1,
      linePriceMinor: 50000,
      menuItemSnapshot: { name: 'Tea' },
    };
    const after = { ...oldLine, quantity: 2, linePriceMinor: 100000 };
    await db.auditLog.createMany({
      data: [
        {
          propertyId: p,
          actorId: user.id,
          actorType: 'staff',
          targetType: 'order',
          targetId: edited.id,
          action: 'order.unpaid_edited',
          reason: 'Guest added a serving',
          before: { revision: 1, totalMinor: 50000, items: [oldLine] },
          after: { revision: 2, totalMinor: 100000, items: [after] },
        },
        {
          propertyId: p,
          actorId: user.id,
          actorType: 'staff',
          targetType: 'manager_action_request',
          targetId: discount.id,
          action: 'transaction.discount.applied',
          reason: 'Supervisor discount',
          before: { discountMinor: 0 },
          after: { kind: 'fixed', amountMinor: 10000 },
        },
      ],
    });
    for (const [q, expected] of [
      ['EXECUTIVE / MANAGEMENT ORDER', executive.id],
      ['DISCOUNT', discounted.id],
      ['MODIFIED ORDER', edited.id],
      ['NOT PAID', edited.id],
    ] as const) {
      const params = historyQuery.parse({ day: 'all', q, pageSize: 100 });
      for (const search of [
        tillOrders(db, user, p, params),
        allOrders(db, manager, p, params),
        find(q),
      ]) {
        const result = await search;
        expect(result.orders.some((o) => o.id === expected)).toBe(true);
      }
    }
    expect(
      (await tillOrders(db, user, p, historyQuery.parse({ day: 'all', q: 'PAID' }))).orders,
    ).toMatchObject([{ id: paid.id, paymentState: 'paid' }]);
    for (const view of ['mine', 'management', 'till'] as const) {
      if (view !== 'management') {
        await expect(assistedOrderChanges(db, user, p, edited.id, view, 1)).rejects.toThrow(
          'Forbidden',
        );
        await expect(
          assistedOrderChanges(
            db,
            {
              ...user,
              roles: [...user.roles, { role: 'manager', propertyId: p, outletId: randomUUID() }],
            },
            p,
            edited.id,
            view,
            1,
          ),
        ).rejects.toThrow('Forbidden');
      }
      const changes = await assistedOrderChanges(db, manager, p, edited.id, view, 1);
      expect(changes.entries).toMatchObject([
        {
          title: 'Order edited',
          by: 'QA Cashier',
          reason: 'Guest added a serving',
          revision: 2,
        },
      ]);
      expect(changes.entries[0]?.at).toBeInstanceOf(Date);
      expect(changes.entries[0]?.changes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ label: 'Order total' }),
          expect.objectContaining({
            label: 'Item changed',
            before: expect.stringContaining('1 × Tea'),
            after: expect.stringContaining('2 × Tea'),
          }),
        ]),
      );
    }
    await expect(
      assistedOrderChanges(db, { ...user, id: other }, p, edited.id, 'mine', 1),
    ).rejects.toThrow('Order history unavailable');
    await expect(
      assistedOrderChanges(
        db,
        {
          ...user,
          roles: [{ role: 'cashier', propertyId: p, outletId: other }],
        },
        p,
        edited.id,
        'till',
        1,
      ),
    ).rejects.toThrow();
    await db.managerActionRequest.delete({ where: { id: discount.id } });
    await db.user.delete({ where: { id: user.id } });
  } finally {
    await db.managerActionRequest.deleteMany({ where: { propertyId: p } });
    await db.user.deleteMany({ where: { id: user.id } });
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
