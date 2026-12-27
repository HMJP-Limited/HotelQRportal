import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { UpdateAdmin, UpdateClient } from './pos-updates.controller.js';
import { digest } from '../auth/mobile-device.js';
import { expireTraces } from './pos-diagnostics.js';
import { defaults, unpack } from './pos-release.js';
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
    const suffix = process.env.POS_LEGACY === '1' ? '-legacy' : '';
    const a = '1.0.0-rc.' + (process.env.POS_FROM ?? '48.37') + suffix,
      b = '1.0.0-rc.' + (process.env.POS_TO ?? '48.57') + suffix;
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
          process.env.POS_FIXTURE +
            '/' +
            v.replace('-legacy', '').split('-rc.')[1] +
            '/release.json',
          'utf8',
        );
        const envelope = JSON.parse(payload);
        const row = { version: v, envelope };
        const meta = unpack(row)!;
        expect(meta.version).toBe(v);
        expect(unpack(row)).toBe(meta);
        expect(unpack({ ...row, envelope: { ...envelope, signature: 'invalid' } })).toBeNull();
        expect(unpack({ ...row, envelope: { ...envelope, data: 'e30=' } })).toBeNull();
        expect(unpack({ ...row, version: '1.0.0' })).toBeNull();
        const clock = vi.spyOn(Date, 'now');
        try {
          clock.mockReturnValue(meta.expires * 1000);
          expect(unpack(row)).toBeNull();
          clock.mockReturnValue(meta.issued * 1000 - 1);
          expect(unpack(row)).toBeNull();
        } finally {
          clock.mockRestore();
        }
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
      const rapid = { ...assign, dispatch: true };
      const forced = { ...rapid, force: true };
      await expect(action({ ...assign, force: true })).rejects.toThrow();
      await expect(admin.change(actor, p, '', forced)).rejects.toThrow();
      await expect(
        admin.change({ ...actor, roles: [{ role: 'manager', propertyId: p }] }, p, 'valid', forced),
      ).rejects.toThrow();
      await expect(action({ ...rapid, immediate: false })).rejects.toThrow();
      await action({ action: 'policy', policy: { ...defaults, rapid: false } });
      await expect(action(rapid)).rejects.toThrow();
      await expect(action(forced)).rejects.toThrow();
      expect(
        await client.check(
          'Device ' + token,
          { version: a, status: 'check', job: '' },
          'HotelQRUpdater/1',
        ),
      ).toMatchObject({ seconds: 1800 });
      await action({ action: 'policy', policy: defaults });
      // An offline PC can claim a committed assignment without a live listener.
      await action(forced);
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({ force: true });
      expect(await check(a)).toMatchObject({ ready: true });
      await action({ action: 'pause', id });
      expect(await check(a)).not.toHaveProperty('target');
      await action({ action: 'resume', id });
      await action({ action: 'policy', policy: { ...defaults, enabled: false } });
      await expect(action(rapid)).rejects.toThrow();
      await expect(action(forced)).rejects.toThrow();
      await action({ action: 'policy', policy: defaults });
      await db.$executeRaw`DELETE FROM pos_updates WHERE "deviceId"=${id}`;
      const waiting = client.check(
        'Device ' + token,
        { version: a, status: 'check', job: '' },
        'HotelQRUpdater/1',
      );
      await expect.poll(async () => (await admin.read(actor, p)).devices[0].listening).toBe(true);
      await expect(admin.change(actor, p, '', rapid)).rejects.toThrow();
      await expect(action({ ...rapid, devices: [id, other] })).rejects.toThrow();
      expect((await admin.read(actor, p)).devices[0].listening).toBe(true);
      await action(rapid);
      const plan = await waiting;
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({
        status: 'dispatching',
        listening: false,
      });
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
      expect(await observe()).toMatchObject({ ready: true, job, target: b, force: false });
      await expect(action(rapid)).rejects.toThrow();
      await expect(action({ ...forced, devices: [id, other] })).rejects.toThrow();
      expect(await observe()).toMatchObject({ force: false });
      await action(forced);
      expect(await observe()).toMatchObject({ ready: true, force: true, job, target: b });
      expect((await admin.read(actor, p)).history[0]?.after).toMatchObject({ force: true });
      await action({ action: 'policy', policy: { ...defaults, rapid: false } });
      expect(await observe()).toMatchObject({ force: false });
      await action({ action: 'policy', policy: defaults });
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({
        status: 'waiting',
        blocker: 'countdown',
      });
      await db.staffRefreshSession.update({
        where: { id: familyId },
        data: { pendingPrints: 1, mobileSeenAt: new Date(Date.now() - 60000) },
      });
      expect(await observe()).toMatchObject({ ready: true });
      expect((await admin.read(actor, p)).devices[0]?.hold).toBeUndefined();
      await db.$executeRaw`UPDATE pos_updates SET status='printing' WHERE "deviceId"=${id}`;
      expect(await observe()).toMatchObject({ ready: true });
      expect(await check(a, 'staged', job)).toMatchObject({ ready: true });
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
      expect(await observe()).toMatchObject({ ready: false });
      await db.tillShift.delete({ where: { id: shift.id } });
      await db.businessDay.delete({ where: { id: day.id } });
      expect(await check(a, 'installing', job)).toMatchObject({ ready: true });
      await expect(action(forced)).rejects.toThrow();
      await expect(check(a, 'installed', job)).rejects.toThrow();
      await check(b, 'installed', job);
      expect((await admin.read(actor, p)).devices[0]).toMatchObject({ force: false });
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
      await expect(admin.change(actor, p, '', { action: 'diagnose', id })).rejects.toThrow();
      await action({ action: 'diagnose', id });
      const probePlan = await check(a);
      expect(probePlan).toHaveProperty('diagnostic');
      const credential = 'Device ' + token;
      const report = {
        id: randomUUID(),
        version: a,
        job: null,
        request: null,
        outcome: 'failed',
        events: [
          {
            utc: Math.floor(Date.now() / 1000),
            stage: 'target',
            code: 'chain',
            value: 32,
            file: 'a'.repeat(64),
          },
        ],
      };
      await expect(client.reportTrace('', report)).rejects.toThrow();
      await expect(
        client.reportTrace(credential, { ...report, text: 'forbidden' }),
      ).rejects.toThrow();
      await expect(
        client.reportTrace(credential, {
          ...report,
          events: [{ ...report.events[0], code: 'private value' }],
        }),
      ).rejects.toThrow();
      await client.reportTrace(credential, report);
      await client.reportTrace(credential, report);
      await expect(admin.diagnostics(actor, other, id)).rejects.toThrow();
      await expect(admin.diagnostics(staff, p, id)).rejects.toThrow();
      await expect(admin.diagnostics(actor, p, other)).rejects.toThrow();
      const logs = await admin.diagnostics(actor, p, id);
      expect(logs.reports).toHaveLength(1);
      expect(logs.pending).toBeTruthy();
      await client.reportTrace(credential, {
        ...report,
        id: randomUUID(),
        outcome: 'diagnostics',
        request: 'diagnostic' in probePlan ? probePlan.diagnostic : null,
      });
      expect((await admin.diagnostics(actor, p, id)).pending).toBeNull();
      expect((await admin.read(actor, p)).devices[0].status).toBe('rolled_back');
      await db.$executeRaw`UPDATE pos_update_traces SET "receivedAt"=now()-interval '31 days' WHERE "deviceId"=${id}`;
      await expireTraces(db);
      expect((await admin.diagnostics(actor, p, id)).reports).toHaveLength(0);
      await db.staffDevice.update({ where: { id }, data: { status: 'blocked' } });
      await expect(client.reportTrace(credential, report)).rejects.toThrow();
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
