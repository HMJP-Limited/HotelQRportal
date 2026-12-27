import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { beforeAll, afterAll, afterEach, test, expect, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { deviceCookie } from './mobile-device.js';
import { AuthService } from './auth.service.js';
import { MfaService } from './mfa.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { StaffManagementService } from './staff-management.service.js';
import { StaffAccessConfigService } from './staff-access-config.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const db = new PrismaClient();
const config = new ConfigService({
  nodeEnv: 'test',
  jwt: { secret: 'timeout-test-local-signing-secret' },
  staff: { publicOrigin: 'https://staff.example.test' },
});
const mfa = new MfaService(config),
  guard = new JwtAuthGuard(db, new Reflector(), config);
const auth = new AuthService(db, guard, mfa),
  settings = new StaffAccessConfigService(db, config, mfa);
const staff = new StaffManagementService(
  db,
  config,
  new AuditService(db),
  {
    send: async () => 'email_unavailable',
  },
  new PhoneEncryptionService(config),
);
const propertyId = randomUUID(),
  id = randomUUID(),
  actor: StaffUserData = {
    id,
    propertyId,
    email: 'owner@example.test',
    name: 'Owner',
    roles: [{ role: 'group_admin', propertyId }],
  };
let userId = '';
beforeAll(async () => {
  await db.property.create({ data: { id: propertyId, name: 'Timeout fixture' } });
  await db.user.create({
    data: {
      id,
      propertyId,
      email: randomUUID() + '@example.test',
      name: 'Owner',
      status: 'active',
    },
  });
  userId = (
    await db.user.create({
      data: { propertyId, email: randomUUID() + '@example.test', name: 'Runner', status: 'active' },
    })
  ).id;
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  await db.roleAssignment.deleteMany({ where: { propertyId } });
  await db.user.deleteMany({ where: { propertyId } });
  await db.property.delete({ where: { id: propertyId } });
  await db.$disconnect();
});
const policy = { idleMinutes: 3, loginHours: 1, inviteHours: 3, resetHours: 1 };
test('hotel defaults, verified owner scope, saved policy and conflict protection', async () => {
  expect((await settings.timeoutPolicy(actor, propertyId)).policy).toEqual({
    idleMinutes: 15,
    loginHours: 12,
    inviteHours: 48,
    resetHours: 2,
  });
  await expect(
    settings.saveTimeouts(
      { ...actor, roles: [{ role: 'manager', propertyId }] },
      propertyId,
      policy,
      0,
    ),
  ).rejects.toMatchObject({ status: 403 });
  await expect(settings.saveTimeouts(actor, randomUUID(), policy, 0)).rejects.toMatchObject({
    status: 403,
  });
  expect(await settings.saveTimeouts(actor, propertyId, policy, 0)).toEqual({
    policy,
    revision: 1,
  });
  await expect(settings.saveTimeouts(actor, propertyId, policy, 0)).rejects.toMatchObject({
    status: 409,
  });
});
test('refresh and polling preserve idle expiry; the server rejects an idle session and late activity', async () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const session = await auth.issueSession(userId);
  const familyId = guard.verifyJwt(session.accessToken).fid!;
  const original = await auth.clock({ id: userId, familyId });
  expect(original).toMatchObject({ idleUntil: start + 180000, expiresAt: start + 3600000 });
  vi.setSystemTime(start + 60000);
  const next = await auth.refresh(session.refreshToken);
  expect(await auth.clock({ id: userId, familyId })).toEqual(original);
  expect(await auth.clock({ id: userId, familyId }, true)).toMatchObject({
    idleUntil: start + 240000,
    expiresAt: start + 3600000,
  });
  vi.setSystemTime(start + 240000);
  await expect(auth.clock({ id: userId, familyId }, true)).rejects.toMatchObject({ status: 401 });
  await expect(auth.refresh(next.refreshToken)).rejects.toMatchObject({ status: 401 });
});
test('absolute session expiry is enforced even with continued activity and refresh rotation', async () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const session = await auth.issueSession(userId);
  const familyId = guard.verifyJwt(session.accessToken).fid!;
  for (let minutes = 2; minutes < 60; minutes += 2) {
    vi.setSystemTime(start + minutes * 60000);
    expect(await auth.clock({ id: userId, familyId }, true)).toMatchObject({
      expiresAt: start + 3600000,
    });
  }
  const next = await auth.refresh(session.refreshToken);
  expect(guard.verifyJwt(next.accessToken).exp * 1000).toBeLessThanOrEqual(start + 3600000);
  vi.setSystemTime(start + 3600000);
  await expect(auth.refresh(next.refreshToken)).rejects.toMatchObject({ status: 401 });
  await expect(auth.clock({ id: userId, familyId }, true)).rejects.toMatchObject({ status: 401 });
});
test('invitation and reset enforce the hotel durations and reject expired redemption', async () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const invite = await staff.invite(actor, {
    propertyId,
    name: 'Invitee',
    email: randomUUID() + '@example.test',
    employmentType: 'employee',
    role: 'runner',
  });
  const reset = await staff.issuePasswordReset(actor, userId, 24, 'Testing hotel expiry');
  expect(new Date(invite.expiresAt).getTime()).toBe(start + 3 * 3600000);
  expect(new Date(reset.expiresAt).getTime()).toBe(start + 3600000);
  const token = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;
  vi.setSystemTime(start + 3600000);
  await expect(staff.inspectCredential(token(invite.activationUrl))).resolves.toMatchObject({
    purpose: 'invite',
  });
  await expect(
    staff.acceptCredential(token(reset.resetUrl!), 'Example-Test-Password-096'),
  ).rejects.toMatchObject({ status: 401 });
  vi.setSystemTime(start + 3 * 3600000);
  await expect(
    staff.acceptCredential(token(invite.activationUrl), 'Example-Test-Password-096'),
  ).rejects.toMatchObject({ status: 401 });
});

test('native credentials require the same device and survive expiry but never logout or staff revocation', async () => {
  const u = await db.user.create({
    data: {
      propertyId,
      email: randomUUID() + '@example.test',
      name: 'Test',
      status: 'active',
      roleAssignments: { create: { role: 'runner', propertyId } },
    },
  });
  const cookie = 'a'.repeat(43);
  const controller = new AuthController(
    auth,
    null!,
    null!,
    staff,
    null!,
    config,
    null!,
    null!,
    null!,
  );
  const cookies: Record<string, string> = { [deviceCookie]: cookie };
  const request = { headers: { 'user-agent': 'HotelQRStaff/3.1.0 Android' }, cookies } as never;
  const reply = {
    request,
    setCookie: (name: string, value: string) => {
      cookies[name] = value;
    },
  } as never;
  async function login() {
    const s = await auth.issueSession(u.id);
    await auth.bindMobileDevice(s.refreshToken, cookie, 'android', '3.1.0');
    const row = await db.staffRefreshSession.findFirstOrThrow({
      where: { userId: u.id, rotatedAt: null, revokedAt: null },
    });
    cookies.hqr_staff_refresh = s.refreshToken;
    const token = await controller.rememberNative(
      { ...actor, id: u.id, familyId: row.id },
      request,
    );
    return { row, token: token.resumeToken };
  }
  const { row, token } = await login();
  await expect(auth.resumeNative(token, 'b'.repeat(43), 'android')).rejects.toThrow();
  await expect(auth.resumeNative(token, cookie, 'ios')).rejects.toThrow();
  await db.staffRefreshSession.update({
    where: { id: row.id },
    data: { expiresAt: new Date(0), idleUntil: new Date(0) },
  });
  const r = await controller.resumeNative({ refreshToken: token }, request, reply);
  expect(r).not.toHaveProperty('refreshToken');
  expect(cookies.hqr_staff_refresh).toMatch(/^srt_/);
  expect(r.user.roles[0]?.role).toBe('runner');
  await auth.logout(cookies.hqr_staff_refresh!);
  await expect(auth.resumeNative(token, cookie, 'android')).rejects.toThrow();
  const second = await login();
  await staff.revokeSessions(actor, u.id, 'Test QR Admin forced sign out');
  await expect(auth.resumeNative(second.token, cookie, 'android')).rejects.toThrow();
  await db.staffDevice.deleteMany({ where: { propertyId } });
});
