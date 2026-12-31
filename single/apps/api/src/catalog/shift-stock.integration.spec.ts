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
    placedAt?: Date,
  ) =>
    db.order.create({
      data: {
        propertyId,
        outletId,
        placedAt,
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
  const sale = await db.order.findFirstOrThrow({
    where: { outletId: inner },
    include: { items: true },
  });
  expect(sale.items).toHaveLength(1);
  for (let attempt = 0; attempt < 2; attempt++) {
    await db.orderItem.update({ where: { id: sale.items[0]!.id }, data: { status: 'voided' } });
    await db.order.update({ where: { id: sale.id }, data: { status: 'voided' } });
    expect(await count(inner)).toBe(1);
  }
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
  const movements: { name: string; stock: import('../finance/stock-window.js').StockPoint }[] = [];
  await stockWindow(db, propertyId, [inner], [], start, end, movements);
  expect(movements).toMatchObject([
    {
      stock: {
        before: 5,
        added: 6,
        transferredIn: 2,
        returns: 2,
        adjustments: 2,
        damages: 1,
        after: 11,
      },
    },
  ]);
  expect(await point(new Date(+start + 1), end)).toMatchObject({ before: 14, added: 0 });
  // A debit and its edit cancel within the same window. Only the transfer leaves stock.
  const line = randomUUID();
  for (const [eventKey, kind, quantity] of [
    ['duty:shift/' + line + '/1', 'adjustment', -3],
    ['duty:shift/' + line + '/2', 'adjustment', 3],
    ['transfer/' + randomUUID(), 'transfer', -5],
  ] as const) {
    await db.stockBalance.update({
      where: { id: balance.id },
      data: { onHand: { increment: quantity } },
    });
    await db.stockMovement.create({
      data: {
        propertyId,
        balanceId: balance.id,
        quantity,
        kind,
        eventKey,
        reason: 'Edit and transfer',
        createdAt: start,
      },
    });
  }
  expect(await point(start, end)).toMatchObject({
    before: 5,
    added: 6,
    returns: 2,
    transferredOut: 5,
    after: 6,
  });
  expect(await point(end, new Date(+end + 1))).toMatchObject({
    before: 6,
    added: 6,
    returns: 0,
    transferredOut: 0,
    after: 12,
  });
});

import { orderAttribution } from '../order/order-attribution.js';
import { outletSelect, summary } from '../finance/pos-summary.js';
it('corrects shift credit in either direction, once per line, preserving financial and stock history', async () => {
  const { propertyId, inner, pool, current, prior, stock, count, order } = await fixture();
  const ownerId = randomUUID();
  await db.user.create({
    data: {
      id: ownerId,
      propertyId,
      email: ownerId + '@example.invalid',
      name: 'Owner',
      status: 'active',
    },
  });
  const roles = [{ propertyId, role: 'group_admin' }];
  const owner = { id: ownerId, email: 'owner@example.invalid', name: 'Owner', roles, propertyId };
  await db.roleAssignment.create({ data: { userId: ownerId, ...roles[0]!, scope: 'hotel' } });
  for (const userId of [current.userId, prior.userId]) {
    await db.user.update({ where: { id: userId }, data: { status: 'active' } });
    await db.roleAssignment.create({
      data: { userId, propertyId, role: 'cashier', scope: 'outlet', outletId: inner },
    });
  }
  const earlier = await db.staffShift.create({
    data: {
      propertyId,
      userId: current.userId,
      role: 'cashier',
      origin: 'staff_login',
      createdBy: ownerId,
      startsAt: new Date(+current.startsAt - 86400000),
      endsAt: current.startsAt,
    },
  });
  await stock(inner, 10);
  const sale = await order(inner, 3);
  const other = await order(inner, 1);
  const move = (version: number, s: typeof current, ids = [sale.id], actor = owner) =>
    orderAttribution(db, actor, propertyId, {
      moveShift: true,
      orders: ids.map((id) => ({ id, version, total: 1000 })),
      change: {
        staffId: s.userId,
        shiftId: s.id,
        updatedAt: s.updatedAt.toISOString(),
        reason: 'Correct overnight handover',
      },
    });
  const site = await db.outlet.findUniqueOrThrow({ where: { id: inner }, select: outletSelect });
  const sales = async (s: typeof current) =>
    (
      await summary(db, [site], {
        operator: s.userId,
        staffShiftId: s.id,
        scope: 'mine',
        start: s.startsAt,
        end: s.endsAt,
      })
    ).bills.map((b) => b.number);
  expect(await count(inner)).toBe(6);
  const limited = { ...owner, id: current.userId, roles: [{ role: 'cashier', propertyId }] };
  await expect(move(0, earlier, [sale.id], limited)).rejects.toThrow(/permission/);
  await expect(move(0, { ...earlier, updatedAt: new Date(0) })).rejects.toThrow(/changed/);
  await expect(move(0, earlier, [sale.id, randomUUID()])).rejects.toThrow();
  const concurrent = await Promise.allSettled([move(0, earlier), move(0, earlier)]);
  expect(concurrent.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await count(inner)).toBe(9);
  expect(await sales(earlier)).toEqual([sale.number]);
  expect(await sales(current)).toEqual([other.number]);
  await expect(move(0, earlier)).rejects.toThrow(/changed/);
  await expect(move(1, earlier)).resolves.toMatchObject({ count: 0 });
  await move(1, current);
  expect(await count(inner)).toBe(6);
  await move(2, prior);
  expect(await count(inner)).toBe(9);
  expect(await sales(prior)).toEqual([sale.number]);
  await move(3, current);
  expect(await count(inner)).toBe(6);
  expect(await db.order.findUnique({ where: { id: sale.id } })).toMatchObject({
    placedAt: sale.placedAt,
    revision: sale.revision,
    financialRevision: sale.financialRevision,
    totalMinor: 1000,
  });
  expect(
    await db.auditLog.count({ where: { targetId: sale.id, action: 'order.shift_moved' } }),
  ).toBe(4);
  await db.order.update({ where: { id: sale.id }, data: { status: 'voided' } });
  expect(await count(inner)).toBe(9);
  await stock(pool, 5);
  const wrong = await order(pool, 1);
  await expect(move(0, current, [other.id, wrong.id])).rejects.toThrow();
  expect(await count(pool)).toBe(4);
  await db.$executeRaw`INSERT INTO staff_page_grants(assignment_id,user_id,property_id,outlet_id,role,tasks) SELECT id,"userId","propertyId","outletId",role,ARRAY['orders.move_shift'] FROM role_assignments WHERE "userId"=${limited.id}`;
  await expect(move(0, current, [other.id, wrong.id], limited)).rejects.toThrow(/permission/);
  const another = await order(inner, 2);
  const next = await db.staffShift.create({
    data: {
      propertyId,
      userId: current.userId,
      role: 'cashier',
      origin: 'staff_login',
      createdBy: ownerId,
      startsAt: new Date(+current.startsAt + 120000),
      endsAt: current.endsAt,
    },
  });
  const batch = [other.id, another.id];
  const preview = await orderAttribution(db, limited, propertyId, {
    moveShift: true,
    orders: batch.map((id) => ({ id, version: 0, total: 1000 })),
  });
  expect(preview).toMatchObject({
    shifts: expect.arrayContaining([expect.objectContaining({ id: next.id })]),
  });
  await expect(move(0, next, batch, limited)).resolves.toMatchObject({ count: 2 });
  expect(await count(inner)).toBe(7);
  expect(await sales(current)).not.toContain(another.number);
  expect(await sales(next)).toEqual(expect.arrayContaining([another.number, other.number]));
  await expect(move(1, next, batch, limited)).resolves.toMatchObject({ count: 0 });
  expect(await count(inner)).toBe(7);
  await db.$executeRaw`DELETE FROM staff_page_grants WHERE user_id=${limited.id}`;
  await expect(move(1, current, batch, limited)).rejects.toThrow(/permission/);
  const old = await order(
    inner,
    2,
    current.userId,
    undefined,
    'placed',
    new Date(+current.startsAt - 1000),
  );
  expect(await count(inner)).toBe(7);
  await move(0, current, [old.id]);
  expect(await count(inner)).toBe(5);
  await move(1, earlier, [old.id]);
  expect(await count(inner)).toBe(7);
  const large = await order(
    inner,
    12,
    current.userId,
    undefined,
    'placed',
    new Date(+current.startsAt - 1000),
  );
  await expect(move(0, current, [large.id])).rejects.toThrow(/SHIFT_OUT_OF_STOCK/);
  expect(await count(inner)).toBe(7);
  expect(
    await db.auditLog.count({ where: { targetId: large.id, action: 'order.shift_moved' } }),
  ).toBe(0);
});

it('lists untouched and movement-only balances until sold within the selected outlet and period', async () => {
  const { inner, pool, stock, order, drink, propertyId } = await fixture();
  const local = await stock(inner, 6);
  await stock(pool, 30);
  const site = await db.outlet.findUniqueOrThrow({ where: { id: inner }, select: outletSelect });
  const start = new Date(Date.now() - 60000);
  const end = new Date(Date.now() + 60000);
  const load = () => summary(db, [site], { scope: 'outlet', start, end });
  const before = await load();
  expect(before.items).toHaveLength(0);
  expect(before.unsoldItems).toMatchObject([
    { name: drink.sku, qty: 0, stock: { stockOutlet: 'Inner', after: 6 } },
  ]);
  await db.stockMovement.create({
    data: {
      propertyId,
      balanceId: local.id,
      quantity: 6,
      kind: 'receive',
      reason: 'Opening receipt',
      eventKey: randomUUID(),
    },
  });
  expect((await load()).unsoldItems).toMatchObject([
    { qty: 0, stock: { added: 6, after: 6, netMovement: 6 } },
  ]);
  await order(inner, 1);
  expect((await load()).unsoldItems).toEqual([]);
});

it('assigns a receipt in overlapping shifts once without changing the receipt or physical balance', async () => {
  const { inner, stock, propertyId } = await fixture();
  const balance = await stock(inner, 17);
  const site = await db.outlet.findUniqueOrThrow({ where: { id: inner }, select: outletSelect });
  const boundary = Date.now() - 60000;
  const received = new Date(boundary - 10000);
  for (const [quantity, at] of [
    [5, boundary - 150000],
    [12, +received],
  ] as const) {
    const movement = await db.stockMovement.create({
      data: {
        propertyId,
        balanceId: balance.id,
        quantity,
        kind: 'receive',
        reason: 'Shift receipt',
        eventKey: randomUUID(),
        createdAt: new Date(at),
      },
    });
    if (quantity === 12)
      await db.auditLog.create({
        data: {
          id: 'stock.receipt_shift/' + movement.id,
          propertyId,
          actorType: 'automation',
          action: 'stock.receipt_shift',
          targetType: 'stock_movement',
          targetId: movement.id,
          after: { effectiveUtc: new Date(boundary).toISOString() },
        },
      });
  }
  for (const [from, to, before, added, after] of [
    [-150000, 0, 0, 5, 5],
    [-30000, 30000, 5, 12, 17],
    [-150000, 30000, 0, 17, 17],
  ] as const) {
    const r = await summary(db, [site], {
      scope: 'outlet',
      start: new Date(boundary + from),
      end: new Date(boundary + to),
    });
    for (const lines of [r.items, r.unsoldItems])
      expect(lines).toMatchObject([{ stock: { before, added, after } }]);
  }
  expect(await db.stockMovement.count({ where: { balanceId: balance.id } })).toBe(2);
  expect(
    await db.stockMovement.count({ where: { balanceId: balance.id, createdAt: received } }),
  ).toBe(1);
});

it('shows attributed activity, net receipts and flavour adjustments on fresh personal reprints', async () => {
  const { inner, pool, stock, propertyId, current, order } = await fixture();
  const { compatibleItemPrint } = await import('../finance/pos-summary.js');
  const balance = await stock(inner, 3);
  const site = await db.outlet.findUniqueOrThrow({ where: { id: inner }, select: outletSelect });
  const start = new Date(Date.now() - 60000),
    end = new Date(Date.now() + 60000);
  const staff = await db.user.create({
    data: { propertyId, name: 'Second seller', email: randomUUID() + '@example.invalid' },
  });
  await db.staffShift.create({
    data: {
      propertyId,
      userId: staff.id,
      role: 'cashier',
      origin: 'staff_login',
      createdBy: staff.id,
      startsAt: start,
      endsAt: end,
    },
  });
  await db.stockMovement.create({
    data: {
      propertyId,
      balanceId: balance.id,
      quantity: 3,
      kind: 'opening',
      eventKey: randomUUID(),
      reason: 'Initial',
      createdAt: new Date(+start - 1),
    },
  });
  const move = async (
    quantity: number,
    kind: string,
    at: Date,
    proof: Record<string, string> = {},
  ) => {
    await db.stockBalance.update({
      where: { id: balance.id },
      data: { onHand: { increment: quantity } },
    });
    const m = await db.stockMovement.create({
      data: {
        propertyId,
        balanceId: balance.id,
        quantity,
        kind,
        reason: 'Count',
        createdAt: at,
        eventKey: randomUUID(),
      },
    });
    await db.auditLog.create({
      data: {
        propertyId,
        actorType: 'automation',
        action: kind === 'receive' ? 'stock.receive' : 'duty-stock.adjust',
        targetType: 'outlet',
        targetId: inner,
        after: { eventKey: m.eventKey, movement: m.id, ...proof },
      },
    });
    return m;
  };
  const receipt = await move(24, 'receive', start);
  const next = new Date(+start + 100);
  await order(inner, 1, current.userId);
  await order(inner, 1, staff.id);
  const run = async (from = start, sites = [site]) =>
    summary(db, sites, { start: from, end, scope: 'mine', operator: current.userId });
  const original = await run();
  expect(original.items[0].stock).toMatchObject({ before: 3, added: 24, after: 25, other: -1 });
  await move(-4, 'adjustment', next, {
    correction: 'receipt',
    receiptMovement: receipt.id,
    corrects: receipt.eventKey,
  });
  const corrected = await run();
  expect(corrected.totals).toEqual(original.totals);
  expect(corrected.items[0].stock).toMatchObject({
    before: 3,
    added: 20,
    adjustments: 0,
    after: 21,
    other: -1,
  });
  expect(corrected.items[0].stock!.entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ staff: 'System', quantity: -4, action: 'Receipt correction' }),
      expect.objectContaining({ staff: 'Server', quantity: -1, action: 'Sold' }),
      expect.objectContaining({ staff: 'Second seller', quantity: -1, action: 'Sold' }),
    ]),
  );
  const label = compatibleItemPrint(corrected.items)[0].name;
  expect(label).toContain('Second seller');
  expect(corrected.items[0].name).not.toContain('Second seller');
  expect((await run(next)).items[0].stock).toMatchObject({
    before: 27,
    added: 0,
    adjustments: -4,
    after: 21,
  });
  await move(1, 'adjustment', next, { correction: 'flavour reclassification' });
  expect((await run()).items[0].stock).toMatchObject({ added: 20, after: 22, adjustments: 1 });
  const otherSite = await db.outlet.findUniqueOrThrow({
    where: { id: pool },
    select: outletSelect,
  });
  expect((await run(start, [otherSite])).items).toEqual([]);
});
