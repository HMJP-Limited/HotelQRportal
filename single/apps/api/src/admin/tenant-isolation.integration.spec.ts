import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AdminPropertyService, AdminUserService } from './admin.services.js';

const prisma = new PrismaClient();
const groupA = randomUUID();
const groupB = randomUUID();
const propertyIds: string[] = [];
const userIds: string[] = [];
const roleIds: string[] = [];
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

function propertyActor(): StaffUserData {
  return {
    id: randomUUID(),
    email: 'property-admin@example.invalid',
    name: 'Property Admin',
    propertyId: anchorId,
    roles: [{ role: 'property_admin', propertyId: anchorId }],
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
    const users = await Promise.all(
      properties.map((property, index) =>
        prisma.user.create({
          data: {
            propertyId: property.id,
            email: `tenant-isolation-${groupA}-${index}@example.invalid`,
            name: `Tenant user ${index}`,
          },
        }),
      ),
    );
    userIds.push(...users.map((user) => user.id));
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

  it('never exposes staff users from another group or an ungrouped property', async () => {
    const visible = await new AdminUserService(prisma).list(groupActor());
    expect(visible.map((user) => user.id).sort()).toEqual(userIds.slice(0, 2).sort());
  });

  it('prevents property administrators from granting or administering group access', async () => {
    const service = new AdminUserService(prisma);
    const targetId = userIds[0]!;
    await expect(
      service.assignRole(
        targetId,
        { propertyId: anchorId, role: 'group_admin', scope: 'hotel' },
        propertyActor(),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.assignRole(
        targetId,
        { propertyId: propertyIds[2]!, role: 'runner', scope: 'hotel' },
        propertyActor(),
      ),
    ).rejects.toMatchObject({ status: 403 });

    const groupRole = await prisma.roleAssignment.create({
      data: { userId: targetId, propertyId: anchorId, role: 'group_admin', scope: 'hotel' },
    });
    roleIds.push(groupRole.id);
    await expect(service.getRoles(targetId, propertyActor())).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.removeRole(groupRole.id, propertyActor())).rejects.toMatchObject({
      status: 403,
    });
  });

  afterAll(async () => {
    await prisma.roleAssignment.deleteMany({ where: { id: { in: roleIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });
});
