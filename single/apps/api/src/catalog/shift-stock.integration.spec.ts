import { randomUUID } from 'node:crypto';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { afterAll, it, expect } from 'vitest';
import { loadSupply, availableStock } from './catalog-inventory.js';
const db = new TenantPrismaClient();
afterAll(() => db.$disconnect());
async function fixture() {
  const { id: propertyId } = await db.property.create({ data: { name: 'Shift QA' } });
  const site = async (name: string) =>
    (await db.outlet.create({ data: { propertyId, nameI18n: { en: name }, type: 'bar' } })).id;
  const inner = await site('Inner'),
    pool = await site('Pool'),
    other = await site('Other');
  const start = new Date(Date.now() - 3600000);
  const staff = async (offset: number) => {
    const { id: userId } = await db.user.create({
      data: { name: 'Server', email: randomUUID() + '@example.invalid', propertyId },
    });
    return db.staffShift.create({
      data: {
        userId,
        propertyId,
        role: 'cashier',
        origin: 'staff_login',
        createdBy: userId,
        startsAt: new Date(+start + offset),
        endsAt: new Date(+start + 7200000),
      },
    });
  };
  const prior = await staff(-86400000),
    current = await staff(0);
  for (const o of [inner, pool])
    await db.$executeRaw`insert into shift_stock_sites values(${o},${propertyId},${start})`;
  async function product(sku: string) {
    return db.menuItem.create({
      data: {
        propertyId,
        sku,
        baseNameI18n: { en: sku },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
        outletMenuItems: {
          create: [inner, pool, other].map((outletId) => ({
            outletId,
            priceMinor: 1000,
            currency: 'NGN',
          })),
        },
      },
      include: { outletMenuItems: true },
    });
  }
  const drink = await product('TDH-RED-001'),
    food = await product('TDH-BLUE-001');
  const stock = (locationKey: string, onHand: number) =>
    db.stockBalance.create({ data: { propertyId, locationKey, onHand, menuItemId: drink.id } });
  const count = async (locationKey: string) =>
    (await db.stockBalance.findFirstOrThrow({ where: { locationKey, menuItemId: drink.id } }))
      .onHand;
  const order = (
    outletId: string,
    quantity = 1,
    actorId: string | null = current.userId,
    product = drink,
    status = 'placed',
  ) =>
    db.order.create({
      data: {
        propertyId,
        outletId,
        number: randomUUID(),
        status,
        currency: 'NGN',
        subtotalMinor: 1000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 1000,
        paymentMethod: 'cash',
        idempotencyKey: randomUUID(),
        events: {
          create: {
            actorType: actorId ? 'staff' : 'guest',
            actorId,
            revision: 1,
            toStatus: status,
          },
        },
        items: {
          create: {
            outletMenuItemId: product.outletMenuItems.find((x) => x.outletId === outletId)!.id,
            menuItemSnapshot: {},
            quantity,
            unitPriceMinor: 1000,
            linePriceMinor: 1000 * quantity,
          },
        },
      },
      include: { items: true },
    });
  return { propertyId, inner, pool, other, current, prior, stock, count, order, food, drink };
}
it('debits current operator only during overlap and reconciles edits, repeats and voids', async () => {
  const { inner, prior, current, stock, count, order } = await fixture();
  await stock(inner, 5);
  await order(inner, 3, prior.userId);
  expect(await count(inner)).toBe(5);
  const o = await order(inner, 3);
  expect(await count(inner)).toBe(2);
  expect(
    await db.$queryRaw`select staff_id,shift_id,deducted from shift_stock_lines where order_id=${o.id}`,
  ).toEqual([{ staff_id: current.userId, shift_id: current.id, deducted: 3 }]);
  await db.order.update({ where: { id: o.id }, data: { status: 'accepted' } });
  expect(await count(inner)).toBe(2);
  const where = { id: o.items[0]!.id };
  await db.orderItem.update({ where, data: { quantity: 2 } });
  expect(await count(inner)).toBe(3);
  await db.orderItem.update({ where, data: { quantity: 4 } });
  expect(await count(inner)).toBe(1);
  await db.orderItem.update({ where, data: { status: 'voided' } });
  await db.order.update({ where: { id: o.id }, data: { status: 'voided' } });
  expect(await count(inner)).toBe(5);
});
it('blocks uncounted, zero and excessive quantities, isolates food, other outlets and bars', async () => {
  const { inner, pool, other, order, stock, drink, food, count, propertyId } = await fixture();
  const binding = drink.outletMenuItems.find((x) => x.outletId === inner)!;
  await loadSupply(db, propertyId, inner, [binding]);
  expect(availableStock({ ...drink, stockBalances: [] }, binding)).toBe(0);
  await expect(order(inner)).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  await stock(inner, 0);
  await stock(pool, 2);
  await expect(order(inner, 1, null)).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  await expect(order(pool, 3)).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  await order(other);
  await order(inner, 1, null, food);
  const o = await order(pool, 2, null);
  expect(await count(pool)).toBe(0);
  await db.order.update({ where: { id: o.id }, data: { status: 'cancelled' } });
  expect(await count(pool)).toBe(2);
  expect(await count(inner)).toBe(0);
});
it('serializes concurrent last-unit sales and rolls back the losing order', async () => {
  const { inner, order, stock, count } = await fixture();
  await stock(inner, 1);
  const results = await Promise.allSettled([order(inner), order(inner)]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await count(inner)).toBe(0);
  expect(await db.order.count({ where: { outletId: inner } })).toBe(1);
});
it('holds card stock immediately, releases abandoned attempts and never debits twice', async () => {
  const { inner, stock, count, order } = await fixture();
  await stock(inner, 2);
  const o = await order(inner, 2, null, undefined, 'cart_pending');
  expect(await count(inner)).toBe(0);
  await db.order.update({ where: { id: o.id }, data: { status: 'placed' } });
  expect(await count(inner)).toBe(0);
  await db.order.update({ where: { id: o.id }, data: { status: 'cancelled' } });
  expect(await count(inner)).toBe(2);
});
it('uses split destination and seller, including reassignment across shifts', async () => {
  const { inner, pool, prior, current, other, stock, count, order } = await fixture();
  await stock(inner, 4);
  await stock(pool, 6);
  const o = await order(other, 2);
  await db.$executeRaw`insert into prep_orders(order_id,source,policy_revision,rule) values(${o.id},${other},1,'{}'::jsonb)`;
  await db.$executeRaw`insert into split_sales(id,order_id,section,destination,staff_id,line_ids) values(${randomUUID()},${o.id},'drinks',${pool},${current.userId},ARRAY[${o.items[0]!.id}])`;
  expect(await count(pool)).toBe(4);
  await db.$executeRaw`update split_sales set destination=${inner} where order_id=${o.id}`;
  expect(await count(inner)).toBe(2);
  expect(await count(pool)).toBe(6);
  await db.$executeRaw`update split_sales set staff_id=${prior.userId} where order_id=${o.id}`;
  expect(await count(inner)).toBe(4);
});
it('rejects a stale interactive checkout and does not persist the line', async () => {
  const { inner, stock, count, order } = await fixture();
  await stock(inner, 1);
  const o = await order(inner);
  await expect(
    db.$transaction(async (tx) => {
      await tx.orderItem.update({ where: { id: o.items[0]!.id }, data: { quantity: 2 } });
    }),
  ).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  expect(await count(inner)).toBe(0);
  expect((await db.orderItem.findUniqueOrThrow({ where: { id: o.items[0]!.id } })).quantity).toBe(
    1,
  );
});
it('restocks a depleted SKU and rejects combined lines that exceed its balance', async () => {
  const { inner, order, stock, count, propertyId, drink } = await fixture();
  const opening = await stock(inner, 0);
  await expect(order(inner)).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  await db.stockBalance.update({ where: { id: opening.id }, data: { onHand: 3 } });
  const o = await order(inner, 2);
  const x = drink.outletMenuItems.find((v) => v.outletId === inner)!;
  await expect(
    db.$transaction(async (tx) => {
      await tx.orderItem.create({
        data: {
          orderId: o.id,
          outletMenuItemId: x.id,
          menuItemSnapshot: {},
          unitPriceMinor: 1000,
          linePriceMinor: 2000,
          quantity: 2,
        },
      });
    }),
  ).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  expect(await count(inner)).toBe(1);
  expect(
    await db.stockMovement.count({
      where: { propertyId, eventKey: { startsWith: 'duty:shift/' } },
    }),
  ).toBe(1);
  await db.$transaction(async (tx) => {
    await tx.orderEvent.deleteMany({ where: { orderId: o.id } });
    await tx.orderItem.deleteMany({ where: { orderId: o.id } });
    await tx.order.delete({ where: { id: o.id } });
  });
  expect(await count(inner)).toBe(3);
});

import { stockIntegrity } from '../foundation/stock-integrity.js';
import { inventoryPlan } from '../foundation/inventory-onboarding.js';
it('reconciles routed debits, flags a historic shortage, and only returns what was deducted', async () => {
  const { inner, other, prior, current, stock, count, order, propertyId: p } = await fixture();
  await stock(inner, 3);
  const day = new Date().toISOString().slice(0, 10);
  const run = () => stockIntegrity(db, p, 'UTC', day, day);
  const before = await order(inner, 2, prior.userId);
  const bill = await order(other, 4);
  await db.$executeRaw`insert into prep_orders(order_id,source,policy_revision,rule) values(${bill.id},${other},1,'{}'::jsonb)`;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`insert into split_sales(id,order_id,section,destination,staff_id,line_ids) values(${randomUUID()},${bill.id},'drinks',${inner},${current.userId},ARRAY[${bill.items[0]!.id}])`;
    await tx.$queryRaw`select 1 from shift_stock_apply(${bill.id},true)`;
  });
  const audit = await run();
  expect(audit.find((r) => r.ticket === before.number)).toMatchObject({
    status: 'Covered at opening',
    actual: 0,
    gap: 0,
  });
  expect(audit.find((r) => r.ticket === bill.number)).toMatchObject({
    source: 'Other',
    outlet: 'Inner',
    actual: 3,
    movements: 3,
    gap: 1,
    status: 'Short deduction',
    cost: null,
  });
  expect(await count(inner)).toBe(0);
  await db.order.update({ where: { id: bill.id }, data: { status: 'voided' } });
  expect(await count(inner)).toBe(3);
  expect((await run()).some((r) => r.ticket === bill.number)).toBe(false);
  const route = (await inventoryPlan(db, p)).routes.find(
    (r) => r.source === inner && r.section === 'drinks',
  )!;
  expect(route.shiftStart).toBeTruthy();
  expect(route.issues).toContain('Counting disabled');
  expect(route.lines.flatMap((l) => l.issues)).not.toContain('Tracking off');
});

it('prints only assigned bar products and rewinds all movements across stock snapshots', async () => {
  const { stockWorksheet } = await import('../order/stock-worksheet.js');
  const { stockWindow } = await import('../finance/stock-window.js');
  const { inner, pool, propertyId, current, stock, order, drink, other } = await fixture();
  const actor = {
    id: current.userId,
    name: 'Server',
    email: 'test@example.invalid',
    propertyId,
    roles: [{ propertyId, role: 'waiter', outletId: inner }],
  } as Parameters<typeof stockWorksheet>[1];
  expect(await stockWorksheet(db, actor, propertyId)).toEqual({
    outlets: [{ id: inner, name: 'Inner' }],
  });
  await expect(stockWorksheet(db, actor, propertyId, pool)).rejects.toThrow();
  await expect(stockWorksheet(db, actor, propertyId, other)).rejects.toThrow();
  const list = await stockWorksheet(db, actor, propertyId, inner);
  expect(list.items).toEqual([{ sku: drink.sku, name: drink.sku, active: true }]);
  const balance = await stock(inner, 5);
  await stock(pool, 18);
  const start = new Date(Date.now() - 60000);
  await db.stockMovement.create({
    data: {
      propertyId,
      balanceId: balance.id,
      quantity: 5,
      kind: 'adjustment',
      reason: 'opening',
      eventKey: randomUUID(),
      createdAt: new Date(+start - 1000),
    },
  });
  const sale = await order(inner, 3);
  const end = new Date(Date.now() + 1000);
  await db.stockBalance.update({ where: { id: balance.id }, data: { onHand: { increment: 6 } } });
  await db.stockMovement.create({
    data: {
      propertyId,
      balanceId: balance.id,
      quantity: 6,
      kind: 'adjustment',
      reason: 'restock',
      eventKey: randomUUID(),
      createdAt: end,
    },
  });
  const point = async (from: Date, to: Date) =>
    (await stockWindow(db, propertyId, [inner, pool], [sale.id], from, to)).get(sale.items[0]!.id);
  expect(await point(start, end)).toMatchObject({
    before: 5,
    added: 0,
    after: 2,
    stockOutlet: 'Inner',
  });
  expect(await point(start, new Date(+end + 1))).toMatchObject({ before: 5, added: 6, after: 8 });
  expect(await point(new Date(+start - 2000), end)).toMatchObject({ before: null, after: 2 });
  expect((await stockWindow(db, propertyId, [pool], [sale.id], start, end)).size).toBe(0);
  const changes = [
    ['receive', 4, 'receipt/'],
    ['transfer_in', 2, 'transfer/'],
    ['adjustment', 1, 'duty:shift/'],
    ['adjustment', 2, 'shift-correction26dec/'],
    ['return', 1, 'receipt-return:'],
    ['waste', -1, 'loss/'],
  ] as const;
  for (const [kind, quantity, prefix] of changes) {
    await db.stockBalance.update({
      where: { id: balance.id },
      data: { onHand: { increment: quantity } },
    });
    await db.stockMovement.create({
      data: {
        propertyId,
        balanceId: balance.id,
        kind,
        quantity,
        eventKey: prefix + randomUUID(),
        reason: 'Report classification',
        createdAt: start,
      },
    });
  }
  expect(await point(start, end)).toMatchObject({ before: 5, added: 6, after: 11 });
  expect(await point(new Date(+start + 1), end)).toMatchObject({ before: 14, added: 0 });
});
