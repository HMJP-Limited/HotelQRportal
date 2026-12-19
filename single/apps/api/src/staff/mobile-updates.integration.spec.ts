import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { MobileAdminController, MobileController } from './mobile.controller.js';
import { publication, readiness } from './mobile-updates.js';
import { defaults } from './pos-release.js';
import type { AuthService } from '../auth/auth.service.js';

it('applies mobile release controls only to approved, bound devices and protects unfinished work', async () => {
  const db = new PrismaClient();
  const p = randomUUID(),
    other = randomUUID(),
    id = randomUUID(),
    phone = randomUUID(),
    second = randomUUID(),
    familyId = randomUUID(),
    o = randomUUID();
  const user = {
    id,
    email: id + '@example.invalid',
    name: 'Test',
    propertyId: p,
    familyId,
    roles: [{ role: 'group_admin', propertyId: p }],
  };
  const admin = new MobileAdminController(
    db,
    { verifyStepUp: (s: string) => s === 'valid' } as AuthService,
    {} as never,
  );
  const client = new MobileController(db, {} as never);
  const draft = {
    platform: 'android',
    minimum: '0.0.0',
    latest: '1.0.10',
    url: 'https://play.google.com/store/apps/details?id=com.hotelqr.staffnative',
    rollout: {
      policy: defaults,
      immediate: true,
      notes: 'Pilot',
      sha256: 'af'.repeat(32),
      audience: 'selected',
      devices: [phone],
    },
  };
  const publish = (v = draft) => admin.publish(user, p, 'valid', publication.parse(v));
  const check = (pending = false, printing = false) =>
    client.checkUpdate(user, { pending, printing });
  const expiresAt = new Date(Date.now() + 3600000);
  try {
    for (const propertyId of [p, other])
      await db.property.create({ data: { id: propertyId, name: 'Mobile test ' + propertyId } });
    await db.user.create({
      data: { id, name: user.name, email: user.email, propertyId: p, passwordHash: 'disabled' },
    });
    for (const device of [phone, second])
      await db.staffDevice.create({
        data: {
          id: device,
          propertyId: device === phone ? p : other,
          platform: 'android',
          lastUser: id,
          digest: randomUUID(),
          status: 'approved',
        },
      });
    await db.staffRefreshSession.create({
      data: {
        id: familyId,
        userId: id,
        familyId,
        tokenHash: randomUUID(),
        expiresAt,
        idleUntil: expiresAt,
        mobilePlatform: 'android',
        mobileVersion: '1.0.9',
        mobileDeviceId: phone,
      },
    });
    expect(readiness.safeParse({ pending: false, printing: false, deviceId: second }).success).toBe(
      false,
    );
    await expect(check()).resolves.toMatchObject({ status: 'unassigned' });
    await expect(admin.versions({ ...user, roles: [] }, p)).rejects.toThrow();
    await expect(admin.versions(user, other)).rejects.toThrow();
    await expect(admin.publish(user, p, '', publication.parse(draft))).rejects.toThrow();
    await expect(
      publish({ ...draft, rollout: { ...draft.rollout, devices: [second] } }),
    ).rejects.toThrow();
    expect(
      publication.safeParse({ ...draft, rollout: { ...draft.rollout, sha256: 'wrong' } }).success,
    ).toBe(false);
    await publish();
    const health = {
      freeMB: 360,
      notifications: false,
      waiting: 1,
      printMs: 980,
      installation: 'idle',
    };
    const report = { pending: false, printing: true, health };
    expect(
      readiness.safeParse({ ...report, health: { ...health, guest: 'invalid' } }).success,
    ).toBe(false);
    expect(
      readiness.safeParse({
        ...report,
        health: { ...health, batteryPct: 14, powerSave: true, blockedChannels: 0, printReview: 1 },
      }).success,
    ).toBe(true);
    for (const invalid of [
      { batteryPct: 101 },
      { batteryPct: -1 },
      { powerSave: 1 },
      { blockedChannels: -1 },
      { printReview: 2.1 },
    ])
      expect(readiness.safeParse({ ...report, health: { ...health, ...invalid } }).success).toBe(
        false,
      );
    expect(readiness.safeParse({ ...report, health: { ...health, freeMB: -1 } }).success).toBe(
      false,
    );
    expect(await client.checkUpdate(user, readiness.parse(report))).not.toHaveProperty('sha256');
    expect((await admin.versions(user, p)).devices).toMatchObject([
      { id: phone, status: 'printing', health },
    ]);
    expect(await check(true)).toMatchObject({ status: 'pending' });
    expect(await check(true)).not.toHaveProperty('url');
    expect(await check(false, true)).toMatchObject({ status: 'printing' });
    expect(await check()).toMatchObject({
      status: 'ready',
      url: draft.url,
      sha256: draft.rollout.sha256,
    });
    await db.outlet.create({
      data: { id: o, propertyId: p, nameI18n: { en: 'Test' }, type: 'restaurant' },
    });
    const day = await db.businessDay.create({
      data: {
        propertyId: p,
        outletId: o,
        openedBy: id,
        businessDate: new Date(),
        openingFloatMinor: 0,
      },
    });
    const shift = await db.tillShift.create({
      data: { businessDayId: day.id, cashierId: id, openingMinor: 0, registerName: 'Test' },
    });
    expect(await check()).toMatchObject({ status: 'open_shift' });
    await db.tillShift.delete({ where: { id: shift.id } });
    await publish({
      ...draft,
      rollout: { ...draft.rollout, policy: { ...defaults, enabled: false } },
    });
    expect(await check()).toMatchObject({ status: 'paused' });
    await publish();
    await db.staffDevice.update({ where: { id: phone }, data: { status: 'pending' } });
    expect(await check()).toMatchObject({ status: 'unassigned' });
    await db.staffDevice.update({ where: { id: phone }, data: { status: 'approved' } });
    await client.register(user, { platform: 'android', version: '1.0.10' });
    expect(await check()).toMatchObject({ status: 'current' });
    const data = await admin.versions(user, p);
    expect(data.history).toHaveLength(3);
    expect(data.devices).toMatchObject([{ id: phone, status: 'current' }]);
    await db.staffDevice.update({ where: { id: phone }, data: { status: 'blocked' } });
    await expect(check()).rejects.toThrow();
  } finally {
    await db.tillShift.deleteMany({ where: { cashierId: id } });
    await db.businessDay.deleteMany({ where: { propertyId: p } });
    await db.user.deleteMany({ where: { propertyId: p } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: { in: [p, other] } } });
    await db.$disconnect();
  }
});
