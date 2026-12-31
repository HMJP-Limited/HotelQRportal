import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { crossShift } from './cross-shift.js';

it('isolates cross-shift service, finance and launch reviews without duplicating partial payments', async () => {
  const db = new PrismaClient();
  try {
    const p = randomUUID(),
      other = randomUUID(),
      now = new Date();
    for (const id of [p, other]) await db.property.create({ data: { id, name: 'Review test' } });
    const outlet = await db.outlet.create({
      data: { propertyId: p, type: 'bar', nameI18n: { en: 'Review Bar' } },
    });
    const order = await db.order.create({
      data: {
        propertyId: p,
        outletId: outlet.id,
        number: randomUUID(),
        placedAt: new Date(+now - 90000000),
        subtotalMinor: 10000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 10000,
        paymentMethod: 'manual_pos',
      },
    });
    for (let i = 0; i < 2; i++)
      await db.payment.create({
        data: {
          orderId: order.id,
          amountMinor: 2500,
          method: 'pos',
          provider: 'hotel_manual',
          idempotencyKey: randomUUID(),
          status: 'captured',
          capturedAt: now,
        },
      });
    expect(await crossShift(db, p, [], false, now)).toBeUndefined();
    expect(await crossShift(db, p, ['service'], false, now)).toEqual([]);
    expect(await crossShift(db, other, ['sales'], false, now)).toEqual([]);
    const result = await crossShift(db, p, ['sales'], false, now);
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({
      due: 5000,
      urgent: true,
      group: 'Balance due',
      order: order.number,
    });
    const owner = await crossShift(db, p, ['sales', 'service'], true, now);
    expect(owner?.some((x) => x.source === 'readiness/payroll')).toBe(true);
    await db.payment.create({
      data: {
        orderId: order.id,
        amountMinor: 5000,
        method: 'pos',
        provider: 'hotel_manual',
        idempotencyKey: randomUUID(),
        status: 'captured',
        capturedAt: now,
      },
    });
    expect((await crossShift(db, p, ['sales'], false, now))?.[0]).toMatchObject({
      group: 'Captured, still placed',
      due: 0,
    });
    await db.order.update({
      where: { id: order.id },
      data: { status: 'completed', deliveredAt: now },
    });
    expect(await crossShift(db, p, ['sales'], false, now)).toEqual([]);
  } finally {
    await db.$disconnect();
  }
});
