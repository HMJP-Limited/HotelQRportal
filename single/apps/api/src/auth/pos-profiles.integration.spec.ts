import { runWithTenantScope } from '../prisma/tenant-context.js';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { randomUUID, randomBytes } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { AdminUserService } from '../admin/admin.services.js';
import { AuthService } from './auth.service.js';
import { hashPassword } from './password.js';
import { MfaService } from './mfa.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import type { ExecutionContext } from '@nestjs/common';
import { MobileController } from '../staff/mobile.controller.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { deviceCookie, digest } from './mobile-device.js';

it.each(['windows', 'android'] as const)(
  'binds PINs to a single approved %s device and enforces lockout, MFA, removal and revocation',
  async (platform) => {
    const db = new PrismaClient();
    const cfg = new ConfigService({
      nodeEnv: 'test',
      jwt: { secret: randomBytes(32).toString('hex') },
    });
    const guard = new JwtAuthGuard(db, new Reflector(), cfg),
      mfa = new MfaService(cfg),
      auth = new AuthService(db, guard, mfa);
    const propertyId = randomUUID(),
      targetId = randomUUID(),
      id = randomUUID(),
      key = randomBytes(32).toString('base64url'),
      version = platform === 'windows' ? '1.0.0-rc.48.117' : '3.0.0',
      cookie = platform === 'windows' ? key : { cookie: key, version },
      password = randomUUID(),
      pin = '691482';
    try {
      await db.property.create({ data: { id: propertyId, name: 'POS profile test' } });
      await db.user.create({
        data: {
          id,
          propertyId,
          passwordHash: await hashPassword(password),
          email: id + '@example.invalid',
          status: 'active',
          name: 'Test cashier',
          roleAssignments: { create: { role: 'cashier', propertyId } },
        },
      });
      const device = await db.staffDevice.create({
        data: {
          digest: digest(key),
          status: 'approved',
          platform,
          propertyId,
          lastUser: id,
          terminal:
            platform === 'android'
              ? { name: 'Test', outletId: '', start: '', cash: true, kiosk: false, routes: [] }
              : { name: 'Test', outletId: '', printer: '', start: '', cash: true },
        },
      });
      const session = await auth.issueSession(id);
      const actor = { id, propertyId, familyId: guard.verifyJwt(session.accessToken).fid! };
      await expect(auth.saveProfile(cookie, actor, password, pin)).rejects.toMatchObject({
        status: 403,
      });
      await auth.bindMobileDevice(session.refreshToken, key, platform, version);
      await expect(auth.saveProfile(cookie, actor, password, '123456')).rejects.toMatchObject({
        status: 400,
      });
      await auth.saveProfile(cookie, actor, password, pin);
      const [profile] = await auth.profiles(cookie);
      expect(
        await auth.profiles(platform === 'windows' ? { cookie: key, version: '3.0.0' } : key),
      ).toEqual([]);
      expect(Object.keys(profile!).sort()).toEqual(['id', 'name']);
      await expect(auth.profileLogin('x'.repeat(43), profile!.id, pin)).rejects.toMatchObject({
        status: 401,
      });
      for (let i = 0; i < 5; i++)
        await expect(auth.profileLogin(cookie, profile!.id, '384701')).rejects.toMatchObject({
          status: 401,
        });
      await expect(auth.profileLogin(cookie, profile!.id, pin)).rejects.toMatchObject({
        status: 401,
      });
      await auth.clearCredentialFailures('pos-pin:' + id);
      expect((await auth.profileLogin(cookie, profile!.id, pin)).user.id).toBe(id);
      if (platform === 'windows') {
        // Upgrade the same approved till without resetting the operator's saved PIN.
        for (const revision of ['1.0.0-rc.48.117', '1.0.0-rc.48.118']) {
          const login = await auth.profileLogin(cookie, profile!.id, pin);
          await auth.bindMobileDevice(login.refreshToken, key, 'windows', revision);
          const authorize = async (url: string) => {
            const req = {
              headers: { authorization: 'Bearer ' + login.accessToken },
              cookies: { [deviceCookie]: key },
              url,
              method: 'POST',
              routeOptions: { url },
              user: undefined as StaffUserData | undefined,
            };
            await runWithTenantScope([propertyId], () =>
              guard.canActivate({
                getClass: () => MobileController,
                getHandler: () => MobileController.prototype.terminal,
                switchToHttp: () => ({ getRequest: () => req }),
              } as unknown as ExecutionContext),
            );
            return req.user!;
          };
          const cashier = await authorize('/api/v1/staff/mobile/terminal');
          expect(
            await new MobileController(db, cfg).terminal(cashier, { version: revision }),
          ).toMatchObject({ name: 'Test' });
          await expect(authorize('/api/v1/staff/outlets/:id/till')).rejects.toMatchObject({
            status: 403,
          });
          await auth.logout(login.refreshToken);
        }
      }
      const privileged = await db.roleAssignment.create({
        data: { userId: id, propertyId, role: 'manager' },
      });
      await expect(auth.profileLogin(cookie, profile!.id, pin)).rejects.toMatchObject({
        status: 403,
      });
      await db.roleAssignment.delete({ where: { id: privileged.id } });
      const targetProfile = randomUUID();
      const target = await db.user.create({
        data: {
          id: targetId,
          propertyId,
          passwordHash: await hashPassword(randomUUID()),
          email: targetId + '@example.invalid',
          status: 'active',
          name: 'Other cashier',
          roleAssignments: { create: { role: 'cashier', propertyId } },
        },
      });
      await db.$executeRaw`INSERT INTO pos_profiles (id,"deviceId","userId","pinHash","authVersion")
        VALUES (${targetProfile},${device.id},${targetId},'unused',${target.authVersion})`;
      const request = (code?: string, selected = targetProfile) =>
        auth.profileLogin(cookie, profile!.id, pin, code, selected);
      await expect(request()).rejects.toMatchObject({ status: 401 });
      const elevated = await db.roleAssignment.create({
        data: { userId: id, propertyId, role: 'group_admin' },
      });
      await expect(request()).rejects.toMatchObject({ status: platform === 'windows' ? 403 : 401 });
      if (platform === 'windows') {
        await db.user.update({
          where: { id },
          data: { mfaSecret: mfa.encrypt(mfa.generate('test@example.invalid').secret) },
        });
        await expect(request()).rejects.toMatchObject({
          response: { error: { code: 'MFA_REQUIRED' } },
        });
        const verify = vi
          .spyOn(mfa, 'verify')
          .mockImplementation((_secret, code) => code === '402581');
        await expect(request('000000')).rejects.toMatchObject({ status: 401 });
        await expect(request('402581', randomUUID())).rejects.toMatchObject({ status: 401 });
        const result = await request('402581');
        expect(result.user.id).toBe(id);
        expect(result.printTarget).toEqual({ propertyId, staffId: targetId });
        expect(
          await db.auditLog.count({
            where: {
              propertyId,
              actorId: id,
              targetId,
              action: 'pos.profile.transactions_requested',
            },
          }),
        ).toBe(1);
        await db.user.update({ where: { id: targetId }, data: { authVersion: { increment: 1 } } });
        await expect(request('402581')).rejects.toMatchObject({ status: 401 });
        verify.mockRestore();
        await db.user.update({ where: { id }, data: { mfaSecret: null } });
      }
      await db.roleAssignment.delete({ where: { id: elevated.id } });
      await db.$executeRaw`DELETE FROM pos_profiles WHERE id=${targetProfile}`;
      await auth.saveProfile(cookie, actor, password);
      expect(await auth.profiles(cookie)).toEqual([]);
      await auth.saveProfile(cookie, actor, password, pin);
      await expect(auth.profileLogin(cookie, profile!.id, pin)).rejects.toMatchObject({
        status: 401,
      });
      const admin = new AdminUserService(db);
      const owner = {
        id: randomUUID(),
        name: 'Owner',
        email: 'owner@example.invalid',
        propertyId,
        roles: [{ propertyId, role: 'group_admin' }],
      };
      if (platform === 'windows') {
        const [previous] = await auth.profiles(cookie);
        await admin.assignRole(id, { propertyId, role: 'waiter', scope: 'property' }, owner);
        const [updated] = await auth.profiles(cookie);
        expect(updated!.name).toBe(previous!.name);
        expect(updated!.id).not.toBe(previous!.id);
        expect(await db.staffRefreshSession.count({ where: { userId: id, revokedAt: null } })).toBe(
          0,
        );
        const login = await auth.profileLogin(cookie, updated!.id, pin);
        expect(login.user.roles.some((r) => r.role === 'waiter')).toBe(true);
        await auth.logout(login.refreshToken);
        expect(await auth.profiles(cookie)).toEqual([updated]);
      }
      const [active] = await auth.profiles(cookie);
      await db.user.update({ where: { id }, data: { authVersion: { increment: 1 } } });
      await expect(auth.profileLogin(cookie, active!.id, pin)).rejects.toMatchObject({
        status: 401,
      });
      if (platform === 'windows') {
        const role = await db.roleAssignment.findFirstOrThrow({
          where: { userId: id, role: 'waiter' },
        });
        await admin.removeRole(role.id, owner);
        expect(await auth.profiles(cookie)).toEqual([]);
      }
      await db.staffDevice.update({ where: { id: device.id }, data: { status: 'blocked' } });
      expect(await auth.profiles(cookie)).toEqual([]);
    } finally {
      await db.staffRefreshSession.deleteMany({ where: { userId: id } });
      await db.staffDevice.deleteMany({ where: { propertyId } });
      await db.roleAssignment.deleteMany({ where: { propertyId } });
      await db.user.deleteMany({ where: { id: { in: [id, targetId] } } });
      await db.property.deleteMany({ where: { id: propertyId } });
      await db.$disconnect();
    }
  },
);
