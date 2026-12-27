import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { ManualPaymentsController } from './manual-payments.controller.js';
import { recordedChange } from './recorded-method.js';
import { SummaryController } from './pos-summary.js';

it('corrects one manual receipt in place, reserves references, preserves attribution and protects closeouts', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID(),
    outletId = randomUUID(),
    id = randomUUID(),
    second = randomUUID(),
    number = 'ROOM-0005';
  const user = (role: string, site: string = outletId) => ({
    id: randomUUID(),
    roles: [{ role, propertyId, outletId: site }],
    email: 'test@example.invalid',
    name: 'Test',
    propertyId,
  });
  const cashier = user('cashier'),
    manager = user('manager');
  const payments = new ManualPaymentsController(db),
    reports = new SummaryController(db);
  const order = {
    propertyId,
    outletId,
    paymentMethod: 'manual_pos',
    subtotalMinor: 1150000,
    totalMinor: 1150000,
    taxMinor: 0,
    serviceChargeMinor: 0,
  };
  const amountMinor = order.totalMinor;
  const at = new Date('2025-12-31T21:00:00Z'),
    end = new Date('2026-01-01T05:00:00Z');
  const period = {
    mode: 'mine' as const,
    site: outletId,
    start: '2025-12-31',
    end: '2025-12-31',
    startTime: '22:00',
    endTime: '06:00',
  };
  try {
    await db.property.create({
      data: {
        id: propertyId,
        name: 'Test ' + propertyId,
        checkoutMethods: ['manual_pos'],
        timeZone: 'Africa/Lagos',
      },
    });
    await db.outlet.create({
      data: { id: outletId, propertyId, type: 'in_room_dining', nameI18n: { en: 'Rooms' } },
    });
    await db.order.createMany({
      data: [
        { ...order, id, number, placedAt: at },
        { ...order, id: second, number: 'ROOM-0010', placedAt: end },
      ],
    });
    const { paymentId } = await payments.confirm(outletId, id, cashier, {
      amountMinor,
      reference: 'OLD-1234',
    });
    const p2 = await payments.confirm(outletId, second, cashier, {
      amountMinor,
      reference: 'SECOND-1234',
    });
    await db.payment.update({ where: { id: paymentId }, data: { paidAt: at, capturedAt: at } });
    await db.payment.update({
      where: { id: p2.paymentId },
      data: { paidAt: end, capturedAt: end },
    });
    const preview = await payments.recorded(outletId, cashier, number);
    const input = recordedChange.parse({
      paymentId,
      from: 'manual_pos',
      to: 'manual_transfer',
      verified: true,
      reason: 'Verified bank credit',
      revision: preview.revision,
      reference: 'BANK-6543',
    });
    expect(recordedChange.safeParse({ ...input, verified: false }).success).toBe(false);
    expect(recordedChange.safeParse({ ...input, to: 'cash_on_delivery' }).success).toBe(false);
    for (const other of [
      user('cashier'),
      user('accountant'),
      user('manager', randomUUID()),
      user('front_desk'),
    ]) {
      await expect(payments.changeRecorded(outletId, other, number, input)).rejects.toThrow();
    }
    const result = await Promise.allSettled(
      [1, 2].map(() => payments.changeRecorded(outletId, cashier, number, input)),
    );
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.payment.findMany({ where: { orderId: id } })).toMatchObject([
      {
        method: 'manual_transfer',
        id: paymentId,
        amountMinor,
        capturedAt: at,
        paidAt: at,
        status: 'captured',
        providerTransactionId: 'BANK-6543',
      },
    ]);
    expect(await db.auditLog.findMany({ where: { targetId: paymentId } })).toMatchObject([
      { actorId: cashier.id, before: { reference: 'OLD-1234' }, after: { reference: 'BANK-6543' } },
    ]);
    expect(await payments.paymentMethod(outletId, cashier, number)).toMatchObject({
      dueMinor: 0,
      enabled: ['manual_pos'],
      method: 'manual_transfer',
    });
    expect(await reports.read(cashier, period)).toMatchObject({
      timed: true,
      totals: { terminal: 0, transfer: amountMinor, net: amountMinor },
    });
    expect(await reports.read(manager, { ...period, mode: 'outlet' })).toMatchObject({
      totals: { orders: 1, terminal: 0, transfer: amountMinor },
    });
    await expect(reports.read(cashier, { ...period, mode: 'outlet' })).rejects.toThrow();
    await expect(reports.read(cashier, { ...period, endTime: undefined })).rejects.toThrow();
    const reverse = recordedChange.parse({
      ...input,
      from: input.to,
      to: input.from,
      revision: input.revision + 1,
      reference: 'SECOND-1234',
    });
    await expect(payments.changeRecorded(outletId, manager, number, reverse)).rejects.toThrow(
      /already used/,
    );
    await payments.changeRecorded(outletId, manager, number, { ...reverse, reference: 'NEW-POS' });
    expect(await reports.read(cashier, period)).toMatchObject({
      totals: { terminal: amountMinor, transfer: 0 },
    });
    await expect(
      payments.changeRecorded(outletId, manager, 'ROOM-0010', {
        ...input,
        paymentId: p2.paymentId,
      }),
    ).rejects.toThrow(/already used/);
    for (const role of ['property_admin', 'group_admin'])
      expect(await payments.recorded(outletId, user(role), number)).toMatchObject({
        method: 'manual_pos',
      });
    await db.user.create({
      data: { id: cashier.id, name: cashier.name, email: cashier.id + '@example.invalid' },
    });
    const liveDay = await db.businessDay.create({
      data: {
        propertyId,
        outletId,
        openedBy: cashier.id,
        businessDate: new Date('2025-12-31'),
        openingFloatMinor: 0,
        openedAt: at,
      },
    });
    const shift = await db.tillShift.create({
      data: {
        businessDayId: liveDay.id,
        cashierId: cashier.id,
        registerName: 'Test till',
        openingMinor: 0,
        openedAt: at,
        closedAt: end,
        countedMinor: 0,
        expectedMinor: 0,
      },
    });
    await expect(payments.recorded(outletId, manager, number)).rejects.toThrow(/closed/);
    await db.tillShift.delete({ where: { id: shift.id } });
    await db.payment.update({
      where: { id: paymentId },
      data: { status: 'refunded', refundedAmountMinor: amountMinor },
    });
    await expect(payments.recorded(outletId, manager, number)).rejects.toThrow(/fully paid/);
    await db.payment.update({
      where: { id: paymentId },
      data: { status: 'captured', refundedAmountMinor: null },
    });
    await db.businessDay.update({
      where: { id: liveDay.id },
      data: {
        propertyId,
        outletId,
        openedBy: cashier.id,
        businessDate: new Date('2025-12-31'),
        openingFloatMinor: 0,
        openedAt: at,
        closedAt: end,
        status: 'closed',
        closedBy: cashier.id,
        expectedClosingCashMinor: 0,
        countedClosingCashMinor: 0,
        varianceMinor: 0,
      },
    });
    await expect(
      payments.changeRecorded(outletId, manager, number, {
        ...input,
        revision: input.revision + 2,
      }),
    ).rejects.toThrow(/closed/);
  } finally {
    await db.tillShift.deleteMany({ where: { businessDay: { propertyId } } });
    await db.businessDay.deleteMany({ where: { propertyId } });
    await db.user.deleteMany({ where: { id: cashier.id } });
    await db.payment.deleteMany({ where: { orderId: { in: [id, second] } } });
    await db.order.deleteMany({ where: { propertyId } });
    await db.outlet.deleteMany({ where: { propertyId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
