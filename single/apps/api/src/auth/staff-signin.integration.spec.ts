import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { randomUUID, randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { AuthService } from './auth.service.js';
import { hashPassword } from './password.js';
import { MfaService } from './mfa.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { StaffLoginSchema } from '@hotelqr/contracts';
import { operations } from '../manager/pos-operations.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

it('enforces sign-in policy for both password and MFA, with no ambiguous phone matches', async () => {
  const db = new PrismaClient(),
    propertyId = randomUUID(),
    id = randomUUID(),
    email = id + '@example.invalid',
    password = randomUUID();
  const config = new ConfigService({
    nodeEnv: 'test',
    jwt: { secret: randomBytes(32).toString('hex') },
  });
  const phones = new PhoneEncryptionService(config),
    auth = new AuthService(
      db,
      new JwtAuthGuard(db, new Reflector(), config),
      new MfaService(config),
      phones,
    );
  const number = '+2348095550147',
    local = '0809 555 0147';
  const change = (mode: 'email' | 'phone' | 'both', revision: number) =>
    operations(db, propertyId, id, {
      area: 'signin',
      reason: 'Check login policy',
      settings: { mode },
      revision,
    });
  try {
    await db.property.create({ data: { id: propertyId, name: 'Login Test' } });
    const account = {
      propertyId,
      name: 'Test',
      passwordHash: await hashPassword(password),
      staffPhoneEnc: phones.encrypt(number),
      roleAssignments: { create: { role: 'cashier', propertyId } },
    };
    await db.user.create({ data: { ...account, id, email } });
    expect(StaffLoginSchema.parse({ email: local, password }).email).toBe(number);
    expect((await auth.login(local, password)).user.id).toBe(id);
    await expect(auth.login(number, 'wrong')).rejects.toMatchObject({ status: 401 });
    await change('email', 0);
    await expect(auth.login(local, password)).rejects.toMatchObject({ status: 401 });
    expect((await auth.login(email, password)).user.id).toBe(id);
    await change('phone', 1);
    await expect(auth.login(email, password)).rejects.toMatchObject({ status: 401 });
    await expect(auth.startMfaEnrollment(email, password)).rejects.toMatchObject({ status: 401 });
    expect((await auth.login(number, password)).user.id).toBe(id);
    await change('both', 2);
    const duplicate = await db.user.create({
      data: { ...account, email: 'dup' + email, staffPhoneEnc: phones.encrypt(number) },
    });
    await expect(auth.login(local, password)).rejects.toMatchObject({ status: 401 });
    await db.user.update({ where: { id: duplicate.id }, data: { status: 'suspended' } });
    await db.user.update({ where: { id }, data: { mfaSecret: 'test' } });
    await expect(auth.login(number, password)).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'MFA_REQUIRED' } },
    });
  } finally {
    await db.$disconnect();
  }
});
