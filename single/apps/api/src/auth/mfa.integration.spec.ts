import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { createHmac, randomUUID } from 'node:crypto';
import { authLookupDigest } from './auth-digest.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { MfaService } from './mfa.service.js';
import { hashPassword } from './password.js';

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
