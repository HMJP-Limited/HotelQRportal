import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { MfaService } from './mfa.service.js';

const prisma = new PrismaClient();
let propertyId = '';
let userId = '';
let auth: AuthService;
let jwtGuard: JwtAuthGuard;

describe('NFR-SEC-004 rotating staff refresh sessions', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Refresh ${randomUUID()}` } });
    propertyId = property.id;
    const user = await prisma.user.create({
      data: { propertyId, email: `refresh-${randomUUID()}@example.invalid`, name: 'Refresh User' },
    });
    userId = user.id;
    const config = new ConfigService({
      nodeEnv: 'test',
      jwt: { secret: 'refresh-integration-secret-that-is-long-enough' },
    });
    jwtGuard = new JwtAuthGuard(prisma, new Reflector(), config);
    auth = new AuthService(prisma, jwtGuard, new MfaService(config));
  });

  it('rotates once, detects reuse, and revokes the entire token family', async () => {
    const initial = await auth.issueSession(userId);
    const rotated = await auth.refresh(initial.refreshToken);
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);
    expect(() => jwtGuard.verifyJwt(rotated.accessToken)).not.toThrow();

    await expect(auth.refresh(initial.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh(rotated.refreshToken)).rejects.toMatchObject({ status: 401 });
  });

  it('revokes a live family on logout without revealing whether a token existed', async () => {
    const session = await auth.issueSession(userId);
    await expect(auth.logout(session.refreshToken)).resolves.toEqual({ revoked: true });
    await expect(auth.refresh(session.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.logout('not-a-token')).resolves.toEqual({ revoked: true });
  });

  it('moves a fresh login to the originating device once, preserving its family and deadlines', async () => {
    const { createHash, randomBytes } = await import('node:crypto');
    const verifier = randomBytes(32).toString('hex');
    const challenge = createHash('sha256').update(verifier).digest('hex');
    const initial = await auth.issueSession(userId);
    const claims = jwtGuard.verifyJwt(initial.accessToken);
    const actor = { id: userId, familyId: claims.fid };
    await expect(auth.startNativeTransfer(actor, 'wrong', challenge)).rejects.toMatchObject({
      status: 401,
    });
    const { code } = await auth.startNativeTransfer(actor, initial.refreshToken, challenge);
    await expect(auth.refresh(initial.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.exchangeNativeTransfer(code, 'a'.repeat(64))).rejects.toMatchObject({
      status: 401,
    });
    const attempts = await Promise.allSettled([
      auth.exchangeNativeTransfer(code, verifier),
      auth.exchangeNativeTransfer(code, verifier),
    ]);
    expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    for (const result of attempts)
      if (result.status === 'fulfilled') {
        expect(jwtGuard.verifyJwt(result.value.accessToken)).toMatchObject({
          fid: claims.fid,
          sessionUntil: claims.sessionUntil,
        });
        await auth.bindMobileDevice(result.value.refreshToken, 'a'.repeat(43), 'android');
        expect(
          await prisma.staffRefreshSession.findUnique({ where: { id: claims.fid } }),
        ).toMatchObject({ mobilePlatform: 'android' });
      }
    await prisma.staffDevice.deleteMany({ where: { propertyId } });
  });
  it('rejects expired native transfers', async () => {
    const { digest } = await import('./mobile-device.js');
    const session = await auth.issueSession(userId);
    const familyId = jwtGuard.verifyJwt(session.accessToken).fid;
    const { code } = await auth.startNativeTransfer(
      { id: userId, familyId },
      session.refreshToken,
      digest('b'.repeat(64)),
    );
    await prisma.staffRefreshSession.update({
      where: { id: familyId },
      data: { mobileSeenAt: new Date(Date.now() - 61000) },
    });
    await expect(auth.exchangeNativeTransfer(code, 'b'.repeat(64))).rejects.toMatchObject({
      status: 401,
    });
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
    await prisma.property.delete({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
