import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';

it('allocates one stable daily reference across outlets, resetting at hotel midnight', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID();
  const outlets = [randomUUID(), randomUUID()];
  const midnight = new Date('2026-12-22T23:00:00Z');
  const create = (outletId: string, placedAt = midnight, isSynthetic = false) =>
    db.order.create({
      data: {
        propertyId,
        outletId,
        number: randomUUID(),
        placedAt,
        isSynthetic,
        subtotalMinor: 10000,
        totalMinor: 10000,
        serviceChargeMinor: 0,
        taxMinor: 0,
        paymentMethod: 'manual_pos',
      },
    });
  try {
    await db.property.create({
      data: { id: propertyId, name: 'Daily QA', timeZone: 'Africa/Lagos' },
    });
    await db.outlet.createMany({
      data: outlets.map((id) => ({ id, propertyId, type: 'restaurant', nameI18n: { en: id } })),
    });
    const first = await create(outlets[0]!, new Date(+midnight - 1));
    expect(first.dailyNumber).toBe('0001');
    expect(first.dailyNumberDate?.toISOString().slice(0, 10)).toBe('2026-12-22');
    expect((await create(outlets[0]!, midnight, true)).dailyNumber).toBeNull();
    const rows = await Promise.all(Array.from({ length: 12 }, (_, i) => create(outlets[i % 2]!)));
    expect(rows.map((r) => r.dailyNumber).sort()).toEqual(
      Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(4, '0')),
    );
    expect(rows[0]?.dailyNumberDate?.toISOString().slice(0, 10)).toBe('2026-12-23');
    await db.property.update({ where: { id: propertyId }, data: { dailyNumberDigits: 5 } });
    const changed = await create(outlets[0]!);
    expect(changed.dailyNumber).toBe('00013');
    expect(
      (await db.order.update({ where: { id: changed.id }, data: { status: 'cancelled' } }))
        .dailyNumber,
    ).toBe('00013');
    await expect(
      db.order.update({ where: { id: changed.id }, data: { dailyNumber: '00999' } }),
    ).rejects.toThrow();
    await db.property.update({ where: { id: propertyId }, data: { dailyNumberDigits: 6 } });
    expect((await create(outlets[1]!)).dailyNumber).toBe('000014');
    expect((await create(outlets[0]!, new Date(+midnight + 86400000))).dailyNumber).toBe('000001');
    expect((await db.order.findUniqueOrThrow({ where: { id: first.id } })).dailyNumber).toBe(
      '0001',
    );
    await db.property.update({ where: { id: propertyId }, data: { dailyNumberDigits: 4 } });
    await db.orderDailyCounter.updateMany({ where: { propertyId }, data: { value: 9999 } });
    expect((await create(outlets[1]!)).dailyNumber).toBe('10000');

    await db.property.update({
      where: { id: propertyId },
      data: { dailyNumberDigits: 12, branding: { recordIdReset: 'weekly' } },
    });
    const afterMidnight = new Date('2026-12-25T00:00:00+01:00');
    const concurrent = await Promise.all(
      [outlets[0]!, outlets[1]!].map((outlet, i) =>
        create(outlet, new Date(+afterMidnight + i * 86400000)),
      ),
    );
    expect(concurrent.map((r) => r.dailyNumber).sort()).toEqual(['000000010001', '000000010002']);
    expect((await create(outlets[0]!, new Date('2026-12-28T00:00:00+01:00'))).dailyNumber).toBe(
      '000000000001',
    );
    for (const [interval, within, reset] of [
      ['monthly', '2027-01-02', '2027-02-01'],
      ['quarterly', '2027-06-01', '2027-07-01'],
      ['yearly', '2028-12-01', '2029-01-01'],
    ] as const) {
      await db.property.update({
        where: { id: propertyId },
        data: { branding: { recordIdReset: interval } },
      });
      const day = (value: string) => new Date(value + 'T00:00:00+01:00');
      expect((await create(outlets[0]!, day(within))).dailyNumber).toBe('000000000001');
      expect((await create(outlets[1]!, day(within))).dailyNumber).toBe('000000000002');
      expect((await create(outlets[1]!, day(reset))).dailyNumber).toBe('000000000001');
    }
    expect((await db.order.findUniqueOrThrow({ where: { id: first.id } })).dailyNumber).toBe(
      '0001',
    );
  } finally {
    await db.order.deleteMany({ where: { propertyId } });
    await db.outlet.deleteMany({ where: { propertyId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
