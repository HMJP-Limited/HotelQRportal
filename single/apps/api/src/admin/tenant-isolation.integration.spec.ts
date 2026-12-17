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

  it('updates only the selected grant, protects the last owner and rejects stale or foreign scope', async () => {
    const service = new AdminUserService(prisma);
    const actor = groupActor(),
      userId = userIds[1]!,
      propertyId = propertyIds[1]!;
    const outlet = await prisma.outlet.create({
      data: { propertyId, type: 'restaurant', nameI18n: { en: 'Dining room' } },
    });
    const foreign = await prisma.outlet.create({
      data: { propertyId: propertyIds[2]!, type: 'restaurant', nameI18n: { en: 'Foreign' } },
    });
    const make = async (role: string, outletId: string | null) => {
      const row = await prisma.roleAssignment.create({
        data: { userId, propertyId, role, outletId },
      });
      roleIds.push(row.id);
      return row;
    };
    const front = await make('front_desk', outlet.id);
    const cashier = await make('cashier', outlet.id);
    const edit = {
      propertyId,
      role: 'cashier' as const,
      outletId: null,
      expected: { role: 'cashier', outletId: outlet.id },
    };
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await expect(service.editRole(userId, cashier.id, edit, propertyActor())).rejects.toMatchObject(
      { status: 403 },
    );
    await expect(
      service.editRole(userId, cashier.id, { ...edit, outletId: foreign.id }, actor),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.editRole(
        userId,
        cashier.id,
        { ...edit, role: 'front_desk', outletId: outlet.id },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(service.editRole(userId, cashier.id, edit, actor)).resolves.toMatchObject({
      id: cashier.id,
      role: 'cashier',
      scope: 'property',
      outletId: null,
    });
    await expect(service.editRole(userId, cashier.id, edit, actor)).rejects.toMatchObject({
      status: 409,
    });
    expect(await prisma.roleAssignment.findUnique({ where: { id: front.id } })).toEqual(front);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).authVersion).toBe(
      before.authVersion + 1,
    );
    expect(
      await prisma.auditLog.count({
        where: { targetId: cashier.id, action: 'admin.role.updated' },
      }),
    ).toBe(1);
    const owner = await make('group_admin', null);
    await expect(
      service.editRole(
        userId,
        owner.id,
        { ...edit, role: 'manager', expected: { role: 'group_admin', outletId: null } },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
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
    await prisma.outlet.deleteMany({ where: { propertyId: { in: propertyIds } } });
    await prisma.roleAssignment.deleteMany({ where: { id: { in: roleIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });
});
