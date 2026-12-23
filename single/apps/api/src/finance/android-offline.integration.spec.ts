import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { OfflineFinanceController } from './offline-finance.controller.js';
import { reloadActor } from '../manager/transaction-policy.js';
it('binds Android shifts to approved devices, outlet, cashier and unique bank evidence', async () => {
  const db = new PrismaClient(),
    service = new OfflineFinanceController(db);
  const propertyId = randomUUID(),
    outletId = randomUUID(),
    other = randomUUID(),
    userId = randomUUID(),
    familyId = randomUUID();
  const date = new Date().toISOString().slice(0, 10);
  try {
    await db.property.create({
      data: {
        id: propertyId,
        name: 'Test ' + propertyId,
        baseCurrency: 'NGN',
        timeZone: 'UTC',
        checkoutMethods: ['manual_pos'],
      },
    });
    await db.outlet.createMany({
      data: [outletId, other].map((id) => ({
        id,
        propertyId,
        type: 'restaurant' as const,
        nameI18n: { en: 'Outlet ' + id },
      })),
    });
    await db.user.create({
      data: {
        id: userId,
        propertyId,
        email: userId + '@example.invalid',
        name: 'QA',
        status: 'active',
        roleAssignments: { create: { propertyId, outletId, role: 'cashier' } },
      },
    });
    const terminal = {
      outletId,
      name: 'Cashier tablet',
      cash: true,
      start: '/',
      kiosk: true,
      routes: [],
    };
    const device = await db.staffDevice.create({
      data: {
        propertyId,
        digest: randomUUID(),
        lastUser: userId,
        terminal,
        platform: 'android',
        status: 'approved',
      },
    });
    const session = await db.staffRefreshSession.create({
      data: {
        id: familyId,
        userId,
        familyId,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 3600000),
        mobileDeviceId: device.id,
        mobilePlatform: 'android',
        mobileVersion: '3.0.0',
      },
    });
    const actor = { ...(await reloadActor(db, userId)), familyId };
    const day = await db.businessDay.create({
      data: {
        propertyId,
        outletId,
        businessDate: new Date(date),
        openingFloatMinor: 0,
        openedBy: userId,
      },
    });
    const order = await db.order.create({
      data: {
        number: randomUUID(),
        propertyId,
        outletId,
        paymentMethod: 'manual_pos',
        subtotalMinor: 50000,
        totalMinor: 50000,
        serviceChargeMinor: 0,
        taxMinor: 0,
        status: 'placed',
      },
    });
    await expect(service.snapshot(other, actor)).rejects.toThrow();
    await expect(service.snapshot(outletId, { ...actor, lockedStation: 'bar' })).rejects.toThrow();
    for (const patch of [
      { status: 'blocked' },
      { status: 'approved', terminal: { ...terminal, cash: false } },
    ]) {
      await db.staffDevice.update({ where: { id: device.id }, data: patch });
      await expect(service.snapshot(outletId, actor)).rejects.toThrow();
    }
    await db.staffDevice.update({ where: { id: device.id }, data: { terminal } });
    const snapshot = await service.snapshot(outletId, actor);
    expect(snapshot.orders.map((x) => x.order)).toEqual([order.id]);
    const reference = 'POS' + randomUUID().replaceAll('-', '').toUpperCase();
    const at = Date.now(),
      entry = {
        id: randomUUID(),
        order: order.id,
        request: null,
        revision: order.financialRevision,
        at,
        method: 'manual_pos' as const,
        amount: 50000,
        reference,
        tendered: null,
      };
    const batch = {
      id: randomUUID(),
      date,
      day: day.id,
      shift: null,
      opened: at,
      closed: at,
      baseline: 0,
      opening: 0,
      counted: 0,
      entries: [entry],
    };
    await service.submit(outletId, actor, batch);
    const decision = {
      id: batch.id,
      checked: true as const,
      reason: 'Checked terminal',
      checks: [{ id: entry.id, reference, reject: null }],
    };
    await expect(
      service.reconcile(outletId, actor, {
        ...decision,
        checks: [{ id: entry.id, reference: 'WRONG', reject: null }],
      }),
    ).rejects.toThrow();
    expect(await db.payment.count({ where: { orderId: order.id } })).toBe(0);
    const result = await service.reconcile(outletId, actor, decision);
    expect(await service.reconcile(outletId, actor, decision)).toEqual(result);
    expect(await db.payment.count({ where: { orderId: order.id } })).toBe(1);
    await db.staffRefreshSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    await expect(service.snapshot(outletId, actor)).rejects.toThrow();
  } finally {
    await db.$disconnect();
  }
});
