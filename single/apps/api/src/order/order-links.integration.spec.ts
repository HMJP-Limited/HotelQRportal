import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { orderNotes } from './order-links.js';

it('limits notes by outlet and reconciles a duplicate only after supervisor review', async () => {
  const db = new PrismaClient(),
    propertyId = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  const actor = {
    id: randomUUID(),
    email: 'manager@example.invalid',
    name: 'Supervisor',
    propertyId,
    roles: [{ role: 'manager', propertyId }],
  };
  const cashier = { ...actor, roles: [{ role: 'cashier', propertyId, outletId: b }] };
  const outletManager = { ...actor, roles: [{ role: 'manager', propertyId, outletId: b }] };
  try {
    await db.property.create({ data: { id: propertyId, name: 'QA ' + propertyId } });
    const menuItemId = randomUUID();
    await db.menuItem.create({
      data: {
        id: menuItemId,
        propertyId,
        sku: menuItemId,
        baseNameI18n: { en: 'Chicken' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    for (const id of [a, b]) {
      await db.outlet.create({
        data: {
          id,
          propertyId,
          nameI18n: { en: id === a ? 'Pool' : 'Restaurant' },
          type: 'restaurant',
        },
      });
      await db.outletMenuItem.create({
        data: { id, outletId: id, menuItemId, priceMinor: 50000, currency: 'NGN' },
      });
    }
    const create = (outletId: string) =>
      db.order.create({
        data: {
          propertyId,
          outletId,
          number: randomUUID(),
          subtotalMinor: 50000,
          taxMinor: 0,
          serviceChargeMinor: 0,
          totalMinor: 50000,
          paymentMethod: 'manual_pos',
          items: {
            create: {
              outletMenuItemId: outletId,
              menuItemSnapshot: { name: 'Chicken' },
              quantity: 1,
              unitPriceMinor: 50000,
              linePriceMinor: 50000,
            },
          },
        },
      });
    const paid = await create(a),
      other = await create(b);
    const reference = other.number,
      input = {
        reference,
        original: paid.number,
        reason: 'Restaurant re-entered the pool order',
        action: 'preview',
      } as const;
    await orderNotes(db, cashier, b, {
      action: 'comment',
      reference,
      message: 'Check first ticket',
    });
    await expect(
      orderNotes(db, cashier, a, { action: 'read', reference: paid.number }),
    ).rejects.toThrow(/unavailable/);
    await expect(orderNotes(db, cashier, b, input)).rejects.toThrow(/Manager/);
    await expect(orderNotes(db, outletManager, b, input)).rejects.toThrow(/manager access/);
    await expect(orderNotes(db, actor, b, input)).rejects.toThrow(/fully paid/);
    await db.payment.create({
      data: {
        orderId: paid.id,
        method: 'manual_pos',
        provider: 'manual',
        amountMinor: 50000,
        status: 'captured',
        idempotencyKey: randomUUID(),
      },
    });
    const preview = await orderNotes(db, actor, b, input);
    if (!preview.review) throw Error('Missing review');
    const confirmation = { ...input, action: 'confirm', review: preview.review } as const;
    await db.order.update({ where: { id: other.id }, data: { revision: 2 } });
    await expect(orderNotes(db, actor, b, confirmation)).rejects.toThrow(/changed/);
    await db.orderItem.updateMany({ where: { orderId: other.id }, data: { status: 'preparing' } });
    await expect(orderNotes(db, actor, b, input)).rejects.toThrow(/Preparation/);
    await db.orderItem.updateMany({
      where: { orderId: other.id },
      data: { status: 'pending', quantity: 2 },
    });
    await expect(orderNotes(db, actor, b, input)).rejects.toThrow(/quantities/);
    await db.orderItem.updateMany({ where: { orderId: other.id }, data: { quantity: 1 } });
    await db.orderItem.updateMany({
      where: { orderId: other.id },
      data: {
        menuItemSnapshot: {
          name: 'Chicken',
          modifiers: [{ groupId: 'sauce', optionId: 'hot', qty: 1 }],
        },
      },
    });
    await expect(orderNotes(db, actor, b, input)).rejects.toThrow(/quantities/);
    await db.orderItem.updateMany({
      where: { orderId: other.id },
      data: { menuItemSnapshot: { name: 'Chicken' } },
    });
    const final = await orderNotes(db, actor, b, input);
    const result = await orderNotes(db, actor, b, { ...confirmation, review: final.review! });
    expect(result.links?.[0]?.number).toBe(paid.number);
    expect(result.notes?.[0]?.message).toBe('Check first ticket');
    await expect(orderNotes(db, actor, b, confirmation)).rejects.toThrow(/already linked/);
    expect((await db.order.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
      'cancelled',
    );
    expect((await db.order.findUniqueOrThrow({ where: { id: paid.id } })).revision).toBe(1);
    expect(await db.payment.count({ where: { orderId: paid.id, status: 'captured' } })).toBe(1);
    expect(
      await db.auditLog.count({ where: { propertyId, action: 'order.duplicate.linked' } }),
    ).toBe(1);
    expect((await orderNotes(db, cashier, b, { action: 'read', reference })).links).toEqual([]);
  } finally {
    const where = { order: { propertyId } };
    await db.notificationEvent.deleteMany({ where: { propertyId } });
    await db.orderEvent.deleteMany({ where });
    await db.payment.deleteMany({ where });
    await db.orderItem.deleteMany({ where });
    await db.order.deleteMany({ where: { propertyId } });
    await db.outletMenuItem.deleteMany({ where: { outlet: { propertyId } } });
    await db.menuItem.deleteMany({ where: { propertyId } });
    await db.outlet.deleteMany({ where: { propertyId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
