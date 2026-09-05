import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AdminPropertyService } from './admin.services.js';

const prisma = new PrismaClient();
const groupA = randomUUID();
const groupB = randomUUID();
const propertyIds: string[] = [];
let anchorId = '';

function groupActor(): StaffUserData {
  return {
    id: randomUUID(),
    email: 'group-a-admin@example.invalid',
    name: 'Group A Admin',
    propertyId: anchorId,
    roles: [{ role: 'group_admin', propertyId: anchorId }],
  };
}

describe('SaaS property-list tenant isolation', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const properties = await Promise.all([
      prisma.property.create({ data: { name: 'Group A anchor', groupId: groupA } }),
      prisma.property.create({ data: { name: 'Group A second', groupId: groupA } }),
      prisma.property.create({ data: { name: 'Group B property', groupId: groupB } }),
      prisma.property.create({ data: { name: 'Ungrouped property' } }),
    ]);
    propertyIds.push(...properties.map((property) => property.id));
    anchorId = properties[0]!.id;
  });

  it('shows a group admin only directly assigned and same-group properties', async () => {
    const visible = await new AdminPropertyService(prisma).list(groupActor());
    expect(visible.map((property) => property.id).sort()).toEqual(propertyIds.slice(0, 2).sort());
  });

  it('allows property creation only inside the administrator group', async () => {
    const service = new AdminPropertyService(prisma);
    await expect(
      service.create({ name: 'Foreign property', groupId: groupB }, groupActor()),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.create({ name: 'Ungrouped property' }, groupActor()),
    ).rejects.toMatchObject({
      status: 403,
    });

    const created = await service.create(
      { name: 'Allowed property', groupId: groupA },
      groupActor(),
    );
    propertyIds.push(created.id);
    expect(created.groupId).toBe(groupA);
  });

  afterAll(async () => {
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });
});
