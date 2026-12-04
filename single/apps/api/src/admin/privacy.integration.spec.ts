import { ConfigService } from '@nestjs/config';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AdminPrivacyService } from './admin.services.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const phones = new PhoneEncryptionService(new ConfigService());
const service = new AdminPrivacyService(prisma, new AuditService(prisma), phones);
let propertyId: string;
let otherPropertyId: string;
let outletId: string;
let subjectId: string;
let otherSubjectId: string;
let guestSessionId: string;

const actor: StaffUserData = {
  id: `privacy-admin-${marker}`,
  email: `privacy-admin-${marker}@integration.invalid`,
  name: 'Privacy administrator',
  propertyId: null,
  roles: [],
};

describe('M-4 NDPA consent register and staff DSAR workflow', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const [property, otherProperty] = await Promise.all([
      prisma.property.create({ data: { name: `Privacy Hotel ${marker}` } }),
      prisma.property.create({ data: { name: `Other Privacy Hotel ${marker}` } }),
    ]);
    propertyId = property.id;
    otherPropertyId = otherProperty.id;
    actor.roles = [{ role: 'property_admin', propertyId }];
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Privacy outlet' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    const [subject, otherSubject, guest] = await Promise.all([
      prisma.user.create({
        data: {
          propertyId,
          email: `dsar-${marker}@integration.invalid`,
          name: 'DSAR Subject',
          staffPhoneEnc: phones.encrypt('+447700900123'),
          passwordHash: 'must-never-be-exported',
          mfaSecret: 'must-never-be-exported',
          ssoSubject: `sso-${marker}`,
          roleAssignments: { create: { propertyId, role: 'runner' } },
        },
      }),
      prisma.user.create({
        data: {
          propertyId: otherPropertyId,
          email: `other-dsar-${marker}@integration.invalid`,
          name: 'Other DSAR Subject',
          roleAssignments: { create: { propertyId: otherPropertyId, role: 'runner' } },
        },
      }),
      prisma.guestSession.create({
        data: {
          outletId,
          qrToken: `privacy-${marker}`,
          signedTokenHash: `privacy-${marker}`,
          notifyPhoneEnc: 'enc:v1:integration:not-returned',
        },
      }),
    ]);
    subjectId = subject.id;
    otherSubjectId = otherSubject.id;
    guestSessionId = guest.id;
    await Promise.all([
      prisma.auditLog.create({
        data: {
          actorId: subjectId,
          actorType: 'staff',
          propertyId,
          action: 'integration.personal_activity',
          before: { email: subject.email },
          ip: '192.0.2.1',
          userAgent: 'Integration browser',
        },
      }),
      prisma.consentRecord.create({
        data: { guestSessionId, scope: 'sms', granted: true, version: 'privacy-notice-v1' },
      }),
    ]);
  });

  it('exports subject activity without authentication credentials', async () => {
    const bundle = await service.exportDsar(subjectId, actor);
    expect(bundle.subject).toMatchObject({
      id: subjectId,
      phoneNumber: '+447700900123',
      email: `dsar-${marker}@integration.invalid`,
    });
    expect(bundle.activity.auditLogs).toHaveLength(1);
    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain('must-never-be-exported');
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('mfaSecret');
  });

  it('enforces property scope and never exposes encrypted guest phone data', async () => {
    await expect(service.exportDsar(otherSubjectId, actor)).rejects.toMatchObject({ status: 403 });
    const register = await service.listConsents(propertyId);
    expect(register).toMatchObject([
      { guestSessionId, scope: 'sms', granted: true, version: 'privacy-notice-v1' },
    ]);
    expect(JSON.stringify(register)).not.toContain('notifyPhoneEnc');
    expect(JSON.stringify(register)).not.toContain('enc:v1');
  });

  it('pseudonymises mutable activity while preserving audit evidence', async () => {
    const result = await service.eraseDsar(subjectId, 'Verified employment DSAR', actor);
    expect(result).toMatchObject({ success: true, status: 'erased' });
    const [user, roles, activity] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: subjectId } }),
      prisma.roleAssignment.findMany({ where: { userId: subjectId } }),
      prisma.auditLog.findFirstOrThrow({
        where: { action: 'integration.personal_activity', actorId: subjectId, propertyId },
      }),
    ]);
    expect(user).toMatchObject({
      status: 'erased',
      staffPhoneEnc: null,
      propertyId: null,
      name: 'Erased staff user',
      passwordHash: null,
      mfaSecret: null,
      ssoSubject: null,
    });
    expect(roles).toHaveLength(0);
    expect(activity).toMatchObject({
      actorId: subjectId,
      ip: '192.0.2.1',
      userAgent: 'Integration browser',
      before: { email: `dsar-${marker}@integration.invalid` },
    });
    await expect(
      prisma.auditLog.findFirstOrThrow({
        where: { action: 'privacy.dsar.erased', targetId: result.pseudonym },
      }),
    ).resolves.toMatchObject({ reason: 'Verified employment DSAR' });
  });

  afterAll(async () => {
    if (propertyId) {
      await prisma.consentRecord.deleteMany({ where: { guestSessionId } });
      await prisma.guestSession.deleteMany({ where: { id: guestSessionId } });
      await prisma.roleAssignment.deleteMany({
        where: { userId: { in: [subjectId, otherSubjectId] } },
      });
      await prisma.user.deleteMany({ where: { id: { in: [subjectId, otherSubjectId] } } });
      await prisma.outlet.deleteMany({ where: { id: outletId } });
      await prisma.property.deleteMany({ where: { id: { in: [propertyId, otherPropertyId] } } });
    }
    await prisma.$disconnect();
  });
});
