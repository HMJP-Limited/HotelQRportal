import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AdminPropertyService } from '../admin/admin.services.js';
import { StaffAuthThemeService } from './staff-auth-theme.service.js';
const setup = new PrismaClient();
const prisma = new TenantPrismaClient();
const service = new StaffAuthThemeService(
  prisma,
  new ConfigService({ staff: { authTheme: 'aura' }, deploymentMode: 'single' }),
);
let ids: string[];
let groupId: string;
let owner: StaffUserData;
const scope = <T>(fn: () => T) =>
  runWithTenantScope(ids.slice(0, 2), fn, { allowPropertyCreation: true });
describe.sequential('Staff auth themes: ownership, inheritance and persistence', () => {
  beforeAll(async () => {
    groupId = randomUUID();
    ids = (
      await Promise.all([
        setup.property.create({ data: { name: 'Auth theme anchor', groupId } }),
        setup.property.create({ data: { name: 'Sibling', groupId } }),
        setup.property.create({ data: { name: 'Unrelated', groupId: randomUUID() } }),
      ])
    ).map((p) => p.id);
    owner = {
      id: randomUUID(),
      email: 'auth-theme-owner@example.invalid',
      name: 'Theme owner',
      propertyId: ids[0]!,
      roles: [{ role: 'group_admin', propertyId: ids[0]! }],
    };
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await setup.$disconnect();
  });
  it('keeps the environment fallback until a theme is selected', async () =>
    expect(await scope(() => service.read(owner))).toEqual({ theme: 'aura' }));
  it('rejects an outlet-scoped owner', async () => {
    await expect(
      scope(() =>
        service.update(
          {
            ...owner,
            roles: [{ role: 'group_admin', propertyId: ids[0]!, outletId: randomUUID() }],
          },
          { theme: 'access_hub' },
        ),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('updates only owner properties even if other hotel staff assignments are present', async () => {
    await scope(() =>
      service.update(
        { ...owner, roles: [...owner.roles, { role: 'runner', propertyId: ids[2]! }] },
        { theme: 'access_hub' },
      ),
    );
    const properties = await setup.property.findMany({ where: { id: { in: ids } } });
    expect(
      properties
        .filter((p) => ids.slice(0, 2).includes(p.id))
        .every((p) => p.staffAuthTheme === 'access_hub'),
    ).toBe(true);
    expect(properties.find((p) => p.id === ids[2])!.staffAuthTheme).toBeNull();
    expect(
      await setup.auditLog.count({
        where: { actorId: owner.id, action: 'staff_auth.theme_changed' },
      }),
    ).toBe(2);
  });
  it('new properties inherit the owner’s chosen authentication theme', async () => {
    const properties = new AdminPropertyService(prisma);
    const created = await scope(() =>
      properties.create({ name: 'New hotel property', groupId }, owner),
    );
    expect(created.staffAuthTheme).toBe('access_hub');
  });
});
