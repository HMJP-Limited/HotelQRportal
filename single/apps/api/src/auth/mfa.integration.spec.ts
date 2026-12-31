import type { ExecutionContext } from '@nestjs/common';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { createHmac, randomUUID } from 'node:crypto';
import { authLookupDigest } from './auth-digest.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { MfaService } from './mfa.service.js';
import { ModernAuthService } from './modern-auth.service.js';
import { hashPassword } from './password.js';

// The browser supplies a verified WebAuthn assertion. Exercise the local second factor
// and challenge consumption against the database.
vi.mock('@simplewebauthn/server', async (original) => ({
  ...(await original<typeof import('@simplewebauthn/server')>()),
  verifyAuthenticationResponse: async () => ({
    verified: true,
    authenticationInfo: { userVerified: true, newCounter: 0, credentialBackedUp: false },
  }),
}));

const prisma = new PrismaClient();
const password = 'Correct-Horse-Battery-Staple-42!';
let propertyId = '';
let userId = '';
let email = '';
let auth: AuthService;
let jwtGuard: JwtAuthGuard;
let recoveryCodes: string[] = [];

describe('NFR-SEC-005/006 privileged staff MFA and step-up', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `MFA ${randomUUID()}` } });
    propertyId = property.id;
    email = `mfa-${randomUUID()}@example.invalid`;
    const user = await prisma.user.create({
      data: {
        propertyId,
        email,
        name: 'MFA Manager',
        passwordHash: await hashPassword(password),
        roleAssignments: { create: { propertyId, role: 'manager', scope: 'hotel' } },
      },
    });
    userId = user.id;
    const config = new ConfigService({
      nodeEnv: 'test',
      jwt: { secret: 'mfa-integration-secret-that-is-long-enough' },
      mfa: { encryptionKey: Buffer.alloc(32, 19).toString('base64'), issuer: 'HotelQR Test' },
    });
    jwtGuard = new JwtAuthGuard(prisma, new Reflector(), config);
    auth = new AuthService(prisma, jwtGuard, new MfaService(config));
  });

  it('requires enrollment, encrypts the secret, and preserves MFA assurance across refresh', async () => {
    await expect(auth.login(email, password)).rejects.toMatchObject({ status: 403 });

    const enrollment = await auth.startMfaEnrollment(email, password);
    const code = currentTotp(enrollment.secret);
    const confirmed = await auth.confirmMfaEnrollment(email, password, code);
    recoveryCodes = confirmed.recoveryCodes;
    expect(recoveryCodes).toHaveLength(10);
    expect(jwtGuard.verifyJwt(confirmed.accessToken).mfaAt).toEqual(expect.any(Number));

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(stored.mfaSecret).toMatch(/^mfa:v1:/);
    expect(stored.mfaSecret).not.toContain(enrollment.secret);

    await expect(auth.login(email, password)).rejects.toMatchObject({ status: 401 });
    await expect(auth.login(email, password, code)).resolves.toHaveProperty('accessToken');

    const refreshed = await auth.refresh(confirmed.refreshToken);
    expect(jwtGuard.verifyJwt(refreshed.accessToken).mfaAt).toEqual(expect.any(Number));
  });

  it('stores only user-bound recovery-code digests and consumes each code once', async () => {
    const code = recoveryCodes[0]!;
    const rows = await prisma.staffMfaRecoveryCode.findMany({ where: { userId } });
    expect(rows).toHaveLength(10);
    expect(rows.some((row) => row.codeHash.includes(code))).toBe(false);

    await expect(auth.login(email, password, code)).resolves.toHaveProperty('accessToken');
    await expect(auth.login(email, password, code)).rejects.toMatchObject({ status: 401 });
  });

  it('locks repeated password failures per normalized account without storing the email', async () => {
    await expect(
      auth.login(`unknown-${randomUUID()}@example.invalid`, 'not-the-password'),
    ).rejects.toMatchObject({ status: 401 });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(auth.login(email.toUpperCase(), `wrong-${attempt}`)).rejects.toMatchObject({
        status: 401,
      });
    }
    await expect(auth.login(email, password, recoveryCodes[1])).rejects.toMatchObject({
      status: 401,
    });
    const principalHash = await authLookupDigest(`password:${email}`);
    const throttle = await prisma.staffAuthThrottle.findUniqueOrThrow({
      where: { principalHash },
    });
    expect(throttle.failedAttempts).toBe(5);
    expect(throttle.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(JSON.stringify(throttle)).not.toContain(email);

    await prisma.staffAuthThrottle.update({
      where: { principalHash },
      data: { lockedUntil: new Date(Date.now() - 1) },
    });
    await expect(auth.login(email, password, recoveryCodes[1])).resolves.toHaveProperty(
      'accessToken',
    );

    await Promise.allSettled(
      Array.from({ length: 5 }, (_, attempt) => auth.login(email, `parallel-wrong-${attempt}`)),
    );
    expect(
      (
        await prisma.staffAuthThrottle.findUniqueOrThrow({
          where: { principalHash },
        })
      ).failedAttempts,
    ).toBe(5);
  });

  it('issues a user-bound five-minute step-up proof after fresh TOTP verification', async () => {
    const enrollment = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = new MfaService(
      new ConfigService({
        nodeEnv: 'test',
        mfa: { encryptionKey: Buffer.alloc(32, 19).toString('base64') },
      }),
    ).decrypt(enrollment.mfaSecret!);
    const proof = await auth.stepUp(userId, currentTotp(secret));

    expect(auth.verifyStepUp(proof.stepUpToken, userId)).toBe(true);
    expect(auth.verifyStepUp(proof.stepUpToken, 'another-user')).toBe(false);
  });

  it('accepts only a fresh signed upstream-MFA assertion for an SSO-only manager', async () => {
    const ssoUser = await prisma.user.create({
      data: {
        propertyId,
        email: `sso-mfa-${randomUUID()}@example.invalid`,
        name: 'SSO MFA Manager',
        ssoIssuer: 'https://identity.example',
        ssoSubject: randomUUID(),
        roleAssignments: { create: { propertyId, role: 'manager', scope: 'hotel' } },
      },
    });
    try {
      const fresh = Date.now();
      const session = await auth.issueSession(ssoUser.id, fresh);
      const assurance = jwtGuard.verifyJwt(session.accessToken).mfaAt;
      await expect(auth.stepUp(ssoUser.id, undefined, assurance)).resolves.toHaveProperty(
        'stepUpToken',
      );
      await expect(
        auth.stepUp(ssoUser.id, undefined, fresh - 5 * 60_000 - 1),
      ).rejects.toMatchObject({ status: 401 });
    } finally {
      await prisma.roleAssignment.deleteMany({ where: { userId: ssoUser.id } });
      await prisma.user.delete({ where: { id: ssoUser.id } });
    }
  });

  it.each([false, true])(
    'requires app enrolment, sign-in and fresh approval proof for Directors (test account %s)',
    async (isTestAccount) => {
      const email = 'director-' + randomUUID() + '@example.invalid';
      const user = await prisma.user.create({
        data: {
          propertyId,
          email,
          name: 'Director MFA',
          isTestAccount,
          passwordHash: await hashPassword(password),
          roleAssignments: { create: { propertyId, role: 'waiter', scope: 'property' } },
        },
      });
      try {
        const prior = await auth.issueSession(user.id, Date.now());
        await prisma.roleAssignment.updateMany({
          where: { userId: user.id },
          data: { role: 'director' },
        });
        await expect(auth.login(email, password)).rejects.toMatchObject({
          response: { error: { code: 'MFA_ENROLLMENT_REQUIRED' } },
        });
        await expect(auth.issueSession(user.id, Date.now())).rejects.toMatchObject({ status: 403 });
        await expect(auth.refresh(prior.refreshToken)).rejects.toMatchObject({ status: 401 });
        const setup = await auth.startMfaEnrollment(email, password);
        const code = currentTotp(setup.secret);
        const session = await auth.confirmMfaEnrollment(email, password, code);
        expect(session.recoveryCodes).toHaveLength(10);
        await expect(auth.login(email, password)).rejects.toMatchObject({
          response: { error: { code: 'MFA_REQUIRED' } },
        });
        await expect(auth.issueSession(user.id, Date.now())).rejects.toMatchObject({ status: 403 });
        await expect(auth.login(email, password, code)).resolves.toHaveProperty('accessToken');
        const { accessToken } = await auth.refresh(session.refreshToken);
        const mfaAt = jwtGuard.verifyJwt(accessToken).mfaAt;
        await expect(auth.stepUp(user.id, undefined, mfaAt)).rejects.toMatchObject({
          response: { error: { code: 'MFA_CODE_REQUIRED' } },
        });
        const proof = await auth.stepUp(user.id, currentTotp(setup.secret), mfaAt);
        expect(auth.verifyStepUp(proof.stepUpToken, user.id)).toBe(true);
        expect(auth.verifyStepUp(proof.stepUpToken, userId)).toBe(false);
      } finally {
        await prisma.roleAssignment.deleteMany({ where: { userId: user.id } });
        await prisma.user.delete({ where: { id: user.id } });
      }
    },
  );

  it('checks every Super Admin action with an MFA proof limited to one request in the same session', async () => {
    const id = randomUUID(),
      email = id + '@example.invalid';
    await prisma.user.create({
      data: {
        id,
        email,
        name: 'Admin verification',
        propertyId,
        passwordHash: await hashPassword(password),
        roleAssignments: { create: { propertyId, role: 'group_admin' } },
      },
    });
    try {
      await expect(auth.login(email, password)).rejects.toMatchObject({ status: 403 });
      const setup = await auth.startMfaEnrollment(email, password);
      const session = await auth.confirmMfaEnrollment(email, password, currentTotp(setup.secret));
      const login = await auth.login(email, password, session.recoveryCodes[0]);
      const claims = jwtGuard.verifyJwt(session.accessToken);
      const req = (method: string, path: string, proof?: string, token = session.accessToken) =>
        runWithTenantScope([propertyId], () =>
          jwtGuard.canActivate({
            getClass: () => class Admin {},
            getHandler: () => function page() {},
            switchToHttp: () => ({
              getRequest: () => ({
                headers: { authorization: 'Bearer ' + token, 'x-step-up-token': proof },
                method,
                url: path,
                routeOptions: { url: path },
              }),
            }),
          } as unknown as ExecutionContext),
        );
      const route = '/api/v1/admin/properties/:propertyId/access-groups';
      expect(await req('GET', route)).toBe(true);
      expect(await req('POST', '/api/v1/auth/mfa/step-up')).toBe(true);
      const denied = { response: { error: { code: 'STEP_UP_REQUIRED' } } };
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
        await expect(req(method, route)).rejects.toMatchObject(denied);
      await expect(req('GET', '/api/v1/greetings/:property/export')).rejects.toMatchObject(denied);
      await expect(auth.stepUp(id, undefined, claims.mfaAt, claims.fid)).rejects.toMatchObject({
        status: 401,
      });
      const { stepUpToken } = await auth.stepUp(
        id,
        session.recoveryCodes[1],
        claims.mfaAt,
        claims.fid,
      );
      await expect(req('PUT', route, stepUpToken, login.accessToken)).rejects.toMatchObject(denied);
      const both = await Promise.allSettled([
        req('PUT', route, stepUpToken),
        req('PUT', route, stepUpToken),
      ]);
      expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      await expect(req('DELETE', route, stepUpToken)).rejects.toMatchObject(denied);
    } finally {
      await prisma.roleAssignment.deleteMany({ where: { userId: id } });
      await prisma.user.delete({ where: { id } });
    }
  });
  it('withholds a Director session after a passkey and consumes app challenges only once', async () => {
    const id = randomUUID();
    const keyId = randomUUID();
    const log = vi.fn();
    const service = new ModernAuthService(
      prisma,
      new ConfigService({
        staff: { webauthnRpId: 'staff.example.com', webauthnOrigin: 'https://staff.example.com' },
      }),
      auth,
      { log } as never,
    );
    await prisma.user.create({
      data: {
        id,
        propertyId,
        email: id + '@example.invalid',
        name: 'Director passkey',
        roleAssignments: { create: { propertyId, role: 'director', scope: 'property' } },
        passkeys: {
          create: {
            id: keyId,
            name: 'Test',
            publicKey: Buffer.alloc(32),
            transports: [],
            deviceType: 'singleDevice',
          },
        },
      },
    });
    async function start() {
      const { challengeId } = await service.authenticationOptions('staff');
      const next = await service.verifyAuthentication(challengeId, { id: keyId } as never, 'staff');
      expect(next).not.toHaveProperty('accessToken');
      expect(next).not.toHaveProperty('refreshToken');
      if (!('authenticatorChallenge' in next)) throw new Error('Missing Director challenge');
      return next;
    }
    try {
      const setup = await start();
      expect(log).not.toHaveBeenCalled();
      const secret = setup.enrollment!.secret;
      const finish = (token: string) => service.finishPasskeySignIn(token, currentTotp(secret));
      await expect(finish(setup.authenticatorChallenge)).resolves.toHaveProperty('recoveryCodes');
      const login = await start();
      expect(login.enrollment).toBeUndefined();
      await expect(
        service.finishPasskeySignIn(login.authenticatorChallenge, 'invalid'),
      ).rejects.toMatchObject({ status: 401 });
      await expect(finish(login.authenticatorChallenge)).resolves.toHaveProperty('accessToken');
      await expect(finish(login.authenticatorChallenge)).rejects.toMatchObject({ status: 401 });
      const revoked = await start();
      await prisma.staffPasskey.delete({ where: { id: keyId } });
      await expect(finish(revoked.authenticatorChallenge)).rejects.toMatchObject({ status: 401 });
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      await prisma.roleAssignment.deleteMany({ where: { userId: id } });
      await prisma.user.delete({ where: { id } });
    }
  });

  afterAll(async () => {
    if (userId) {
      await prisma.roleAssignment.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
    if (email) {
      await prisma.staffAuthThrottle.deleteMany({
        where: {
          principalHash: await authLookupDigest(`password:${email}`),
        },
      });
    }
    if (propertyId) await prisma.property.delete({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});

function currentTotp(secret: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) {
    bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  }
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(message).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
