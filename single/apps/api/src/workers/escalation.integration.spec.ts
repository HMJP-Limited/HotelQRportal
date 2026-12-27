import { randomUUID as uuid } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect, vi } from 'vitest';
import { MobileInboxController } from '../staff/mobile-inbox.controller.js';
import { escalate } from './mobile-alerts.processor.js';

it('routes outstanding work to active supervisors only and retries failed devices independently', async () => {
  const db = new PrismaClient();
  const propertyId = uuid(),
    o = uuid(),
    other = uuid(),
    inbox = new MobileInboxController(db);
  const actor = {
    id: uuid(),
    propertyId,
    roles: [{ role: 'manager', outletId: o, propertyId }],
    name: 'Test',
    email: uuid() + '@example.invalid',
  };
  const sender = {
    send: vi.fn(async (token: string) => {
      if (token === 'retry') throw Error('offline');
      return 'accepted';
    }),
  };
  const past = new Date(Date.now() - 240000),
    future = new Date(Date.now() + 3600000);
  try {
    await db.property.create({ data: { id: propertyId, name: 'Escalation test' } });
    for (const id of [o, other])
      await db.outlet.create({
        data: { id, propertyId, type: 'restaurant', nameI18n: { en: 'Test' } },
      });
    for (const token of ['ok', 'retry', 'blocked', 'cashier', 'other', 'expired', 'revoked']) {
      const id = token === 'ok' ? actor.id : uuid(),
        device = uuid(),
        familyId = uuid();
      await db.user.create({
        data: {
          id,
          propertyId,
          email: uuid() + '@example.invalid',
          name: 'Test',
          passwordHash: 'disabled',
          roleAssignments: {
            create: {
              role: token === 'cashier' ? 'cashier' : 'manager',
              propertyId,
              outletId: token === 'other' ? other : o,
            },
          },
        },
      });
      await db.staffDevice.create({
        data: {
          id: device,
          propertyId,
          digest: uuid(),
          lastUser: 'Test',
          platform: 'android',
          status: token === 'blocked' ? 'blocked' : 'approved',
        },
      });
      await db.staffRefreshSession.create({
        data: {
          id: familyId,
          userId: id,
          familyId,
          tokenHash: uuid(),
          mobileDeviceId: device,
          mobilePlatform: 'android',
          mobilePushToken: 'fcm:' + token,
          expiresAt: future,
          idleUntil: token === 'expired' ? past : future,
          revokedAt: token === 'revoked' ? past : null,
        },
      });
    }
    const ids = Array.from({ length: 6 }, () => uuid());
    await db.order.createMany({
      data: ids.map((id, i) => ({
        id,
        number: uuid(),
        propertyId,
        outletId: o,
        status: i === 1 ? 'ready' : 'placed',
        placedAt: past,
        readyAt: past,
        kdsNotifiedAt: past,
        isSynthetic: i === 2,
        releaseAt: i === 3 ? future : null,
        subtotalMinor: 100,
        totalMinor: 100,
        serviceChargeMinor: 0,
        taxMinor: 0,
        paymentMethod: i === 1 ? 'manual_pos' : 'cash_on_delivery',
      })),
    });
    await inbox.sync(o, actor, { kind: 'placed', ids: [ids[4]!], read: [ids[4]!] });
    await db.order.update({ where: { id: ids[5] }, data: { status: 'cancelled' } });
    expect(await inbox.review(o, actor)).toEqual({ minutes: 5, counts: [] });
    await expect(inbox.review(other, actor)).rejects.toThrow();
    await expect(
      inbox.configure(o, { ...actor, roles: [{ role: 'cashier', propertyId }] }, { minutes: 2 }),
    ).rejects.toThrow();
    const { counts } = await inbox.configure(o, actor, { minutes: 2 });
    expect(counts.map((row) => [row.kind, row.count])).toEqual([
      ['payment', 1],
      ['placed', 1],
      ['ready', 1],
    ]);
    await expect(escalate(db, sender)).rejects.toThrow('delivery incomplete');
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(sender.send).toHaveBeenCalledWith('ok', { event: 'supervisor', outletId: o });
    await escalate(db, sender);
    expect(sender.send).toHaveBeenCalledTimes(2);
    await db.$executeRaw`UPDATE mobile_supervisor_alerts SET "retryAt"=now() WHERE NOT delivered AND "orderId"=${ids[0]}`;
    sender.send.mockResolvedValue('accepted');
    await Promise.all([escalate(db, sender), escalate(db, sender)]);
    expect(sender.send).toHaveBeenCalledTimes(3);
    expect(sender.send).toHaveBeenLastCalledWith('retry', { event: 'supervisor', outletId: o });
    await inbox.configure(o, actor, { kind: 'payment', through: counts[0]!.through.toISOString() });
    expect((await inbox.review(o, actor)).counts.map((v) => v.kind)).toEqual(['placed', 'ready']);
    await db.order.update({ where: { id: ids[0] }, data: { status: 'accepted' } });
    expect((await inbox.review(o, actor)).counts.map((v) => v.kind)).toEqual(['ready']);
    const data = {
      actorType: 'staff',
      actorId: 'requester',
      propertyId,
      action: 'mobile.help',
      targetId: o,
      createdAt: new Date(Date.now() - 180000),
    };
    await db.auditLog.create({ data });
    await Promise.all([escalate(db, sender), escalate(db, sender)]);
    await escalate(db, sender);
    expect(sender.send).toHaveBeenCalledTimes(5);
    const second = await db.auditLog.create({ data });
    await db.auditLog.create({ data: { ...data, action: 'mobile.help.ack', reason: second.id } });
    await escalate(db, sender);
    expect(sender.send).toHaveBeenCalledTimes(5);
    const targetId = uuid();
    const task = {
      propertyId,
      actorType: 'staff',
      actorId: actor.id,
      action: 'station.incident',
      targetId,
      targetType: 'incident',
      after: { status: 'open', outletId: o, due: Date.now() - 5000 },
    };
    await db.auditLog.create({ data: task });
    await Promise.all([escalate(db, sender), escalate(db, sender)]);
    expect(sender.send).toHaveBeenCalledTimes(7);
    await escalate(db, sender);
    expect(sender.send).toHaveBeenCalledTimes(7);
    await db.auditLog.create({ data: { ...task, after: { ...task.after, status: 'resolved' } } });
    await escalate(db, sender);
    expect(sender.send).toHaveBeenCalledTimes(7);
    expect(await inbox.configure(o, actor, { minutes: 0 })).toEqual({ minutes: 0, counts: [] });
  } finally {
    await db.order.deleteMany({ where: { propertyId } });
    await db.roleAssignment.deleteMany({ where: { propertyId } });
    await db.user.deleteMany({ where: { propertyId } });
    await db.outlet.deleteMany({ where: { propertyId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
