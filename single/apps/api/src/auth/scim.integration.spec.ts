import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { ScimService } from './scim.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
let propertyId = '';
let userId = '';
let service: ScimService;

describe('SCIM staff lifecycle', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `SCIM Hotel ${marker}` } });
    propertyId = property.id;
    service = new ScimService(
      prisma,
      new ConfigService({
        sso: { defaultPropertyId: propertyId, defaultRole: 'property_admin' },
      }),
    );
  });

  it('provisions an idempotent property-scoped user and default role', async () => {
    const created = await service.create({
      externalId: `identity-${marker}`,
      userName: `scim-${marker}@example.com`,
      active: true,
      name: { formatted: 'SCIM Manager' },
    });
    userId = created.id;
    expect(created).toMatchObject({ active: true, name: { formatted: 'SCIM Manager' } });
    await expect(
      service.create({
        externalId: `identity-${marker}`,
        userName: `scim-${marker}@example.com`,
        active: true,
        name: { formatted: 'SCIM Manager Updated' },
      }),
    ).resolves.toMatchObject({ id: userId, name: { formatted: 'SCIM Manager Updated' } });
    await expect(
      prisma.roleAssignment.count({
        where: { userId, propertyId, role: 'property_admin' },
      }),
    ).resolves.toBe(1);
  });

  it('filters, patches, and deprovisions without deleting the audit identity', async () => {
    const listed = await service.list(`userName eq "scim-${marker}@example.com"`);
    expect(listed).toMatchObject({ totalResults: 1, itemsPerPage: 1 });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await Promise.all([
      prisma.staffRefreshSession.create({
        data: {
          userId,
          familyId: randomUUID(),
          tokenHash: randomUUID().replaceAll('-', ''),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      }),
      prisma.staffBadge.create({
        data: {
          userId,
          label: 'SCIM lifecycle badge',
          tokenHash: randomUUID().replaceAll('-', ''),
          pinHash: 'not-a-real-pin-hash',
          createdBy: 'scim-test',
        },
      }),
    ]);
    await expect(
      service.patch(userId, {
        Operations: [{ op: 'replace', path: 'active', value: false }],
      }),
    ).resolves.toMatchObject({ active: false });
    const inactive = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(inactive.authVersion).toBe(before.authVersion + 1);
    expect(await prisma.staffRefreshSession.count({ where: { userId, revokedAt: null } })).toBe(0);
    expect(await prisma.staffBadge.count({ where: { userId, revokedAt: null } })).toBe(0);

    await expect(
      service.patch(userId, {
        Operations: [{ op: 'replace', path: 'active', value: true }],
      }),
    ).resolves.toMatchObject({ active: true });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).authVersion).toBe(
      before.authVersion + 2,
    );
    await service.deactivate(userId);
    await expect(prisma.user.findUniqueOrThrow({ where: { id: userId } })).resolves.toMatchObject({
      status: 'inactive',
      authVersion: before.authVersion + 3,
    });
  });

  it('rejects malformed and oversized userName filters without regex backtracking', async () => {
    await expect(service.list(`userName eq "${'!@'.repeat(5_000)}"`)).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.list('userName eq "manager@@example.com"')).rejects.toMatchObject({
      status: 400,
    });
  });

  afterAll(async () => {
    if (userId) {
      await prisma.roleAssignment.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
