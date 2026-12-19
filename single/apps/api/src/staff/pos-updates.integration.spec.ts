import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { UpdateAdmin, UpdateClient } from './pos-updates.controller.js';
import { digest } from '../auth/mobile-device.js';
import { defaults } from './pos-release.js';
import type { AuthService } from '../auth/auth.service.js';
it.runIf(process.env.POS_FIXTURE)(
  'restricts assignments to approved devices and owners, respects shifts, pauses, rollback and status validation',
  async () => {
    const db = new PrismaClient();
    const admin = new UpdateAdmin(db, {
      verifyStepUp: (s: string) => s === 'valid',
    } as AuthService);
    const client = new UpdateClient(db);
    const p = randomUUID(),
      o = randomUUID(),
      id = randomUUID(),
      other = randomUUID(),
      token = randomBytes(32).toString('base64url');
    const actor = {
      id: randomUUID(),
      email: 'pilot@example.invalid',
      name: 'QA',
      propertyId: p,
      roles: [{ role: 'group_admin', propertyId: p }],
    };
    const check = (v: string, status = 'check', job = '') =>
      client.check('Device ' + token, { version: v, status, job });
    const action = (body: unknown) => admin.change(actor, p, 'valid', body);
    const a = '1.0.0-rc.21',
      b = '1.0.0-rc.22';
    try {
      await db.property.create({ data: { id: p, name: 'POS test ' + p } });
      await db.outlet.create({
        data: { id: o, propertyId: p, nameI18n: { en: 'Pilot' }, type: 'restaurant' },
      });
      const terminal = {
        name: 'QA',
        outletId: o,
        printer: '',
        cash: false,
        start: '',
        channel: 'pilot',
      };
      await db.staffDevice.create({
        data: {
          id,
          lastUser: actor.id,
          propertyId: p,
          status: 'approved',
          platform: 'windows',
          terminal,
          digest: digest(token),
        },
      });
      for (const v of [a, b]) {
        const payload = readFileSync(
          process.env.POS_FIXTURE + '/' + v.slice(-2) + '/release.json',
          'utf8',
        );
        await db.$executeRaw`INSERT INTO pos_releases VALUES (${v},${payload}::jsonb,${p})`;
      }
      await expect(client.check('', {})).rejects.toThrow();
      await expect(admin.read(actor, other)).rejects.toThrow();
      await expect(admin.read({ ...actor, roles: [] }, p)).rejects.toThrow();
      await expect(admin.change(actor, p, '', {})).rejects.toThrow();
      expect(await check(a)).toMatchObject({ seconds: 1800 });
      expect((await admin.read(actor, p)).releases.length).toBe(2);
      await db.user.create({
        data: {
          id: actor.id,
          name: 'Test',
          email: actor.id + '@example.invalid',
          propertyId: p,
          passwordHash: 'disabled',
        },
      });
      const familyId = randomUUID();
      const staff = {
        ...actor,
        familyId,
        roles: [{ role: 'cashier', propertyId: p, outletId: o }],
      };
      await db.staffRefreshSession.create({
        data: {
          id: familyId,
          familyId,
          userId: actor.id,
          mobileDeviceId: id,
          mobilePlatform: 'windows',
          mobileVersion: a,
          tokenHash: randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      await expect(client.request({ ...staff, roles: [] }, { version: b })).rejects.toThrow();
      await expect(client.request(staff, { version: a })).rejects.toThrow();
      await expect(client.request(staff, { version: b, immediate: true })).rejects.toThrow();
      expect(await client.available(staff)).toMatchObject({
        state: 'approval',
        candidate: b,
        requested: false,
      });
      for (let i = 0; i < 2; i++)
        expect(await client.request(staff, { version: b })).toMatchObject({
          state: 'approval',
          requested: true,
        });
      const requested = await admin.read(actor, p);
      expect(requested.devices[0]).toMatchObject({ requested: b, target: null });
      expect(requested.history.filter((h) => h.action === 'win.update.request')).toHaveLength(1);
      expect(await check(a)).not.toHaveProperty('target');
      const assign = { action: 'assign', devices: [id], target: b, immediate: true };
      await expect(action({ ...assign, devices: [other] })).rejects.toThrow();
      await action(assign);
      const plan = await check(a);
      expect(plan).toMatchObject({ ready: true });
      const firstJob = 'job' in plan ? plan.job! : '';
      expect(await client.available(staff)).toMatchObject({ state: 'ready', target: b });
      await client.check('Device ' + token, {
        version: a,
        status: 'failed',
        job: firstJob,
        reason: 'tls',
      });
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({
        status: 'failed',
        reason: 'tls',
      });
      expect(await client.request(staff, { version: b })).toMatchObject({
        state: 'failed',
        requested: true,
      });
      expect(await check(a)).not.toHaveProperty('target');
      await action({ action: 'retry', id });
      const retry = await check(a);
      const job = 'job' in retry ? retry.job! : '';
      expect(job).not.toBe(firstJob);
      expect(retry).toMatchObject({ ready: true });
      const observe = () =>
        client.check('Device ' + token, {
          version: a,
          status: 'observe',
          job,
          blocker: 'countdown',
        });
      await client.check('Device ' + token, {
        version: a,
        status: 'downloading',
        job,
        percent: 55,
      });
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({
        percent: 55,
        status: 'downloading',
      });
      expect(await observe()).toMatchObject({ ready: false });
      await check(a, 'waiting', job);
      expect(await observe()).toMatchObject({ ready: true, job, target: b });
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({
        status: 'waiting',
        blocker: 'countdown',
      });
      await db.staffRefreshSession.update({
        where: { id: familyId },
        data: { pendingPrints: 1, mobileSeenAt: new Date(Date.now() - 60000) },
      });
      expect(await observe()).toMatchObject({ ready: false });
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({ hold: 'printing' });
      await db.staffRefreshSession.create({
        data: {
          familyId: randomUUID(),
          userId: actor.id,
          mobileDeviceId: id,
          mobilePlatform: 'windows',
          tokenHash: randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
          mobileSeenAt: new Date(),
          pendingPrints: 0,
        },
      });
      expect(await observe()).toMatchObject({ ready: true });
      await action({ action: 'pause', id });
      expect(await observe()).toMatchObject({ ready: false });
      expect(await check(a)).not.toHaveProperty('target');
      await action({ action: 'resume', id });
      await action({ action: 'policy', policy: { ...defaults, enabled: false } });
      expect(await check(a)).not.toHaveProperty('target');
      await action({ action: 'policy', policy: defaults });
      const day = await db.businessDay.create({
        data: {
          propertyId: p,
          outletId: o,
          openedBy: actor.id,
          businessDate: new Date(),
          openingFloatMinor: 0,
        },
      });
      const shift = await db.tillShift.create({
        data: { businessDayId: day.id, cashierId: actor.id, openingMinor: 0, registerName: 'Test' },
      });
      expect(await check(a, 'staged', job)).toMatchObject({ ready: false });
      await db.tillShift.delete({ where: { id: shift.id } });
      await db.businessDay.delete({ where: { id: day.id } });
      expect(await check(a, 'installing', job)).toMatchObject({ ready: true });
      await expect(check(a, 'installed', job)).rejects.toThrow();
      await check(b, 'installed', job);
      await action({ action: 'rollback', id });
      expect(await check(b)).toMatchObject({ ready: true, rollback: true });
      const rollbackPlan = await check(b);
      if (!('job' in rollbackPlan) || !rollbackPlan.job) throw Error('Rollback job missing');
      await check(b, 'installing', rollbackPlan.job);
      await check(a, 'rolled_back', rollbackPlan.job);
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({
        version: a,
        status: 'rolled_back',
      });
      await db.staffDevice.update({ where: { id }, data: { status: 'blocked' } });
      await expect(check(b)).rejects.toThrow();
      await expect(client.request(staff, { version: b })).rejects.toThrow();
    } finally {
      await db.tillShift.deleteMany({ where: { cashierId: actor.id } });
      await db.businessDay.deleteMany({ where: { propertyId: p } });
      await db.user.deleteMany({ where: { propertyId: p } });
      await db.outlet.deleteMany({ where: { id: o } });
      await db.property.deleteMany({ where: { id: p } });
      await db.$disconnect();
    }
  },
);
