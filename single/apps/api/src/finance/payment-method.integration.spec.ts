import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { ManualPaymentsController } from './manual-payments.controller.js';

it('corrects one eligible unpaid order in scope, with an audit trail and separate settlement', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID(),
    outletId = randomUUID(),
    id = randomUUID(),
    roomId = randomUUID();
  const actor = {
    id: randomUUID(),
    name: 'QA',
    email: 'qa@example.invalid',
    propertyId,
    roles: [{ role: 'cashier', propertyId, outletId }],
  };
  const service = new ManualPaymentsController(db);
  const number = '3E57-20261221-0005';
  const correction = {
    from: 'cash_on_delivery',
    to: 'manual_pos',
    reason: 'Guest chose POS',
    revision: 1,
  } as const;
  try {
    await db.property.create({
      data: {
        id: propertyId,
        name: 'Test ' + id,
        checkoutMethods: ['manual_pos', 'manual_transfer'],
      },
    });
    await db.outlet.create({
      data: { id: outletId, propertyId, nameI18n: { en: 'Rooms' }, type: 'in_room_dining' },
    });
    await db.room.create({ data: { id: roomId, propertyId, number: '314', floor: '3' } });
    await db.order.create({
      data: {
        propertyId,
        outletId,
        id,
        number,
        roomId,
        paymentMethod: 'cash_on_delivery',
        subtotalMinor: 1100000,
        taxMinor: 0,
        serviceChargeMinor: 50000,
        totalMinor: 1150000,
      },
    });
    expect(await service.list(outletId, actor)).toEqual([]);
    expect(await service.list(outletId, actor, '', undefined, undefined, 'enabled')).toMatchObject([
      { number, destination: 'Room 314', dueMinor: 1150000 },
    ]);
    await expect(service.paymentMethod(outletId, actor, '0005')).rejects.toThrow();
    await expect(
      service.correctMethod(outletId, id, { ...actor, roles: [] }, correction),
    ).rejects.toThrow();
    const changes = await Promise.allSettled([
      service.correctMethod(outletId, id, actor, correction),
      service.correctMethod(outletId, id, actor, correction),
    ]);
    expect(changes.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    expect(await service.paymentMethod(outletId, actor, number)).toMatchObject({
      method: 'manual_pos',
      revision: 2,
      dueMinor: 1150000,
    });
    expect(await db.payment.count({ where: { orderId: id } })).toBe(0);
    expect(await db.auditLog.findMany({ where: { targetId: id } })).toMatchObject([
      {
        actorId: actor.id,
        action: 'order.payment_method.corrected',
        before: { method: 'cash_on_delivery' },
        after: { method: 'manual_pos' },
      },
    ]);
    const next = {
      ...correction,
      revision: 2,
      from: 'manual_pos' as const,
      to: 'manual_transfer' as const,
    };
    await expect(
      service.correctMethod(outletId, id, actor, { ...next, to: 'cash_on_delivery' }),
    ).rejects.toThrow(/disabled/);
    const payment = { amountMinor: 1150000, reference: randomUUID() };
    await expect(
      service.confirm(outletId, id, actor, { ...payment, expectedMethod: 'manual_transfer' }),
    ).rejects.toThrow(/changed/);
    const receipt = await service.confirm(outletId, id, actor, {
      ...payment,
      expectedMethod: 'manual_pos',
    });
    expect(await service.confirm(outletId, id, actor, payment)).toEqual(receipt);
    await expect(service.correctMethod(outletId, id, actor, next)).rejects.toThrow(/unpaid/);
    expect((await service.paymentMethod(outletId, actor, number)).dueMinor).toBe(0);
  } finally {
    await db.payment.deleteMany({ where: { orderId: id } });
    await db.order.deleteMany({ where: { id } });
    await db.room.deleteMany({ where: { id: roomId } });
    await db.outlet.deleteMany({ where: { id: outletId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});

it.each(['manual_pos', 'manual_transfer'] as const)(
  'settles the full %s balance once without a slip reference',
  async (expectedMethod) => {
    const db = new PrismaClient();
    const propertyId = randomUUID(),
      outletId = randomUUID(),
      id = randomUUID();
    const actor = {
      id: randomUUID(),
      name: 'QA',
      email: 'qa@example.invalid',
      propertyId,
      roles: [{ role: 'cashier', propertyId, outletId }],
    };
    const service = new ManualPaymentsController(db);
    const number = 'TEST-' + id.slice(0, 8);
    const amountMinor = 200025;
    const body = { amountMinor, expectedMethod };
    try {
      await db.property.create({
        data: { id: propertyId, name: 'Test ' + id, checkoutMethods: [expectedMethod] },
      });
      await db.outlet.create({
        data: { id: outletId, propertyId, nameI18n: { en: 'Pool Bar' }, type: 'restaurant' },
      });
      await db.order.create({
        data: {
          propertyId,
          outletId,
          id,
          number,
          paymentMethod: expectedMethod,
          subtotalMinor: amountMinor,
          taxMinor: 0,
          serviceChargeMinor: 0,
          totalMinor: amountMinor,
        },
      });
      await expect(service.confirm(outletId, id, { ...actor, roles: [] }, body)).rejects.toThrow();
      await expect(
        service.confirm(outletId, id, actor, { ...body, amountMinor: amountMinor - 1 }),
      ).rejects.toThrow(/balance has changed/);
      expect(await db.payment.count({ where: { orderId: id } })).toBe(0);
      const [first, retry] = await Promise.all([
        service.confirm(outletId, id, actor, body),
        service.confirm(outletId, id, actor, body),
      ]);
      expect(retry).toEqual(first);
      expect(await db.payment.findMany({ where: { orderId: id } })).toMatchObject([
        { id: first.paymentId, method: expectedMethod, amountMinor, status: 'captured' },
      ]);
      expect(
        await db.auditLog.findMany({ where: { targetId: id, action: 'manual.payment.confirmed' } }),
      ).toMatchObject([
        {
          actorId: actor.id,
          after: { paymentId: first.paymentId, generatedReference: true, amountMinor },
        },
      ]);
      expect((await service.paymentMethod(outletId, actor, number)).dueMinor).toBe(0);
    } finally {
      await db.payment.deleteMany({ where: { orderId: id } });
      await db.order.deleteMany({ where: { id } });
      await db.outlet.deleteMany({ where: { id: outletId } });
      await db.property.deleteMany({ where: { id: propertyId } });
      await db.$disconnect();
    }
  },
);
