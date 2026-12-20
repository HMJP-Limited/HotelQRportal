import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { beforeAll, afterAll, afterEach, test, expect, vi } from 'vitest';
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
