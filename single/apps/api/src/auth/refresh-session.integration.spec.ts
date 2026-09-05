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

  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
    await prisma.property.delete({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
