import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import {
  defaultDeskPolicy,
  STAFF_PORTAL_THEMES,
  UpdateStaffAppearanceSchema,
} from '@hotelqr/contracts';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AdminPropertyService } from '../admin/admin.services.js';
import { StaffAppearanceService } from './staff-appearance.service.js';

const setup = new PrismaClient();
const prisma = new TenantPrismaClient();
const service = new StaffAppearanceService(prisma);
const groupId = randomUUID();
let ids: string[];
let owner: StaffUserData;
const inHotel = <T>(fn: () => T) =>
  runWithTenantScope(ids.slice(0, 2), fn, { allowPropertyCreation: true });

describe.sequential(
  'Staff portal themes: persistence, owner authorization and tenant boundaries',
  () => {
    beforeAll(async () => {
      const properties = await Promise.all([
        setup.property.create({ data: { name: 'Theme hotel anchor', groupId } }),
        setup.property.create({ data: { name: 'Theme hotel second property', groupId } }),
        setup.property.create({ data: { name: 'Unrelated hotel', groupId: randomUUID() } }),
      ]);
      ids = properties.map((p) => p.id);
      owner = {
        id: randomUUID(),
        email: 'theme-owner@example.invalid',
        name: 'Theme owner',
        propertyId: ids[0]!,
        roles: [{ role: 'group_admin', propertyId: ids[0]! }],
      };
    });
    afterAll(async () => {
      // Keep append-only audit records intact. The isolated test database is disposable.
      await prisma.$disconnect();
      await setup.$disconnect();
    });
    it('defaults an existing hotel to Slate Operations', async () => {
      expect(await inHotel(() => service.read(owner))).toEqual({ theme: 'slate_operations' });
    });
    it('rejects property admins, ordinary staff and outlet-scoped group admins', async () => {
      for (const role of ['property_admin', 'manager', 'kitchen', 'runner']) {
        await expect(
          inHotel(() =>
            service.update(
              { ...owner, roles: [{ role, propertyId: ids[0]! }] },
              { theme: 'graphite_night' },
            ),
          ),
        ).rejects.toMatchObject({ status: 403 });
      }
      await expect(
        inHotel(() =>
          service.update(
            {
              ...owner,
              roles: [{ role: 'group_admin', propertyId: ids[0]!, outletId: randomUUID() }],
            },
            { theme: 'graphite_night' },
          ),
        ),
      ).rejects.toMatchObject({ status: 403 });
    });
    it('rejects unknown themes and attempts to supply a property scope', () => {
      expect(UpdateStaffAppearanceSchema.safeParse({ theme: 'unknown' }).success).toBe(false);
      expect(
        UpdateStaffAppearanceSchema.safeParse({ theme: 'graphite_night', propertyId: ids[2] })
          .success,
      ).toBe(false);
    });
    it('persists the owner choice across the group and audits it without changing another hotel', async () => {
      await inHotel(() =>
        service.update(
          { ...owner, roles: [...owner.roles, { role: 'waiter', propertyId: ids[2]! }] },
          { theme: 'graphite_night' },
        ),
      );
      const rows = await setup.property.findMany({
        where: { id: { in: ids } },
        select: { id: true, staffPortalTheme: true },
      });
      expect(
        rows
          .filter((p) => ids.slice(0, 2).includes(p.id))
          .every((p) => p.staffPortalTheme === 'graphite_night'),
      ).toBe(true);
      expect(rows.find((p) => p.id === ids[2])!.staffPortalTheme).toBe('slate_operations');
      const audits = await setup.auditLog.findMany({
        where: { actorId: owner.id, action: 'staff_portal.theme_changed' },
      });
      expect(audits).toHaveLength(2);
      expect(audits[0]).toMatchObject({
        before: { theme: 'slate_operations' },
        after: { theme: 'graphite_night' },
      });
    });
    it('returns the persisted theme to staff assigned only to the second property', async () => {
      const staff = { ...owner, roles: [{ role: 'runner', propertyId: ids[1]! }] };
      expect(
        await runWithTenantScope([ids[1]!], () => new StaffAppearanceService(prisma).read(staff)),
      ).toEqual({ theme: 'graphite_night' });
    });
    it('does not create duplicate audits when saving the already-active theme', async () => {
      await inHotel(() => service.update(owner, { theme: 'graphite_night' }));
      expect(await setup.auditLog.count({ where: { actorId: owner.id } })).toBe(2);
    });
    it('new properties in the hotel inherit its active theme', async () => {
      const created = await inHotel(() =>
        new AdminPropertyService(prisma).create({ name: 'New hotel wing', groupId }, owner),
      );
      expect(created.staffPortalTheme).toBe('graphite_night');
    });
    it.each(STAFF_PORTAL_THEMES.filter((theme) => theme.family !== 'Original themes'))(
      'persists $name for the owner and staff without affecting another hotel',
      async ({ id: theme }) => {
        const auditsBefore = await setup.auditLog.count({ where: { actorId: owner.id } });
        await inHotel(() => service.update(owner, { theme }));
        const staff = { ...owner, roles: [{ role: 'runner', propertyId: ids[1]! }] };
        expect(await runWithTenantScope([ids[1]!], () => service.read(staff))).toEqual({ theme });
        const unrelated = await setup.property.findUniqueOrThrow({ where: { id: ids[2] } });
        expect(unrelated.staffPortalTheme).toBe('slate_operations');
        expect(await setup.auditLog.count({ where: { actorId: owner.id } })).toBeGreaterThan(
          auditsBefore,
        );
        const auditsAfter = await setup.auditLog.count({ where: { actorId: owner.id } });
        await inHotel(() => service.update(owner, { theme }));
        expect(await setup.auditLog.count({ where: { actorId: owner.id } })).toBe(auditsAfter);
      },
    );
    it('supports switching back to Slate without overwriting unrelated property settings', async () => {
      await inHotel(() => service.update(owner, { theme: 'slate_operations' }));
      const row = await setup.property.findUniqueOrThrow({ where: { id: ids[0] } });
      expect(row).toMatchObject({
        name: 'Theme hotel anchor',
        baseCurrency: 'NGN',
        staffPortalTheme: 'slate_operations',
      });
    });
    it('scopes display policy revisions, locks and audits to the selected hotel', async () => {
      const id = ids[0]!;
      const settings = defaultDeskPolicy();
      expect(await inHotel(() => service.policy(owner, id))).toEqual(settings);
      settings.groupThemes = {
        director: 'stores',
        supervisor: 'accounts',
        cashier: 'heritage_desk',
      };
      expect(settings.allowWorkspace).toBe(false);
      settings.themes.accounts.header = 'white';
      settings.sections.cashier = 'inter';
      const cashier = { ...owner, roles: [{ role: 'cashier', propertyId: id }] };
      await expect(inHotel(() => service.policy(cashier, id, settings))).rejects.toMatchObject({
        status: 403,
      });
      await expect(inHotel(() => service.policy(owner, ids[2]!, settings))).rejects.toMatchObject({
        status: 403,
      });
      const saved = await inHotel(() => service.policy(owner, id, settings));
      expect(saved).toEqual({ ...settings, revision: 1 });
      expect(await inHotel(() => service.policy(cashier, id))).toEqual(saved);
      expect(await inHotel(() => service.policy(owner, ids[1]!))).toEqual(defaultDeskPolicy());
      await expect(inHotel(() => service.policy(owner, id, settings))).rejects.toMatchObject({
        status: 409,
      });
      const updates = await setup.auditLog.findMany({
        where: { actorId: owner.id, action: 'staff_portal.display_policy_changed' },
      });
      expect(updates).toHaveLength(1);
      expect(updates[0]).toMatchObject({
        propertyId: id,
        before: defaultDeskPolicy(),
        after: saved,
      });
    });
  },
);
