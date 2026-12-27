import { DirectorController } from './director.controller.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { StaffTeamController } from '../auth/staff-team.controller.js';
import { OwnerOrdersController } from '../order/owner-orders.js';
import { personalAccess } from '../staff/my-access.js';
import { directorScope, rights, saveDirector } from './director-policy.js';
import { OversightController } from './oversight.controller.js';
import { reloadActor } from './transaction-policy.js';

it('inherits the complete Director role for regular and live test users without individual grants', async () => {
  const db = new PrismaClient();
  const p = randomUUID();
  try {
    await db.property.create({ data: { id: p, name: 'Parity', timeZone: 'Africa/Lagos' } });
    await db.outlet.create({
      data: { propertyId: p, type: 'restaurant', nameI18n: { en: 'Cafe' } },
    });
    async function account(role: string, isTestAccount = false) {
      const { id } = await db.user.create({
        data: {
          name: role,
          isTestAccount,
          propertyId: p,
          email: randomUUID() + '@example.invalid',
          roleAssignments: { create: { propertyId: p, role, scope: 'property' } },
        },
      });
      return reloadActor(db, id);
    }
    const owner = await account('group_admin');
    const standard = await account('director');
    const test = await account('director', true);
    const waiter = await account('waiter', true);
    const team = new StaffTeamController(db, {} as never, {} as never, {} as never);
    const reports = new OversightController(db, {} as never, {} as never);
    const orders = new OwnerOrdersController(db, {} as never, {} as never);
    const panel = new DirectorController(db, {} as never);
    const range = { from: '2025-01-01T00:00', to: '2025-02-01T00:00' };
    expect(await panel.trade(standard, p, range)).toMatchObject({
      full: true,
      departments: [{ name: 'Cafe', revenue: 0 }],
    });
    await expect(
      panel.trade(standard, p, { ...range, outlet: randomUUID() }),
    ).rejects.toMatchObject({ status: 403 });
    const old = await directorScope(db, p, standard.id);
    // Legacy settings must retain preferences without restricting the role.
    const legacy = { ...old.config, revision: 1, grants: ['finance'], target: 123 };
    await db.$executeRaw`insert into director_settings(property_id,user_id,assignments,revision,config)
      values(${p},${standard.id},${old.assignments}::text[],1,${JSON.stringify(legacy)}::jsonb)`;
    expect((await directorScope(db, p, standard.id)).config.target).toBe(123);
    for (const user of [standard, test]) {
      expect((await directorScope(db, p, user.id)).config.grants).toEqual(rights);
      const access = (await personalAccess(db, user)).properties[0]!.entries;
      expect(access.filter((e) => e.area === 'Director workspace')).toHaveLength(12);
      expect(access.every((e) => !e.additional)).toBe(true);
      expect(await reports.directory(user, p)).toMatchObject([{ executive: true }]);
      const staff = await team.list(user, p);
      expect(staff.readOnly).toBe(true);
      expect(staff.staff.every((s) => !s.editable)).toBe(true);
      await expect(team.list(user, p, 'true')).rejects.toMatchObject({ status: 403 });
    }
    await expect(team.list(waiter, p)).rejects.toMatchObject({ status: 403 });
    const beneficiaries = (
      await orders.list(p, owner, undefined, undefined, 'directory')
    ).people.map((x) => x.id);
    expect(beneficiaries.sort()).toEqual([owner.id, standard.id, test.id].sort());
    const saved = await db.$transaction((tx) =>
      saveDirector(tx, p, standard.id, owner.id, { ...legacy, grants: [] }),
    );
    expect(saved.config.grants).toEqual(rights);
    expect(saved.config.schedules).toEqual([]);
    const limited = await db.$transaction((tx) =>
      saveDirector(tx, p, standard.id, owner.id, {
        ...saved.config,
        granular: true,
        grants: ['finance'],
        schedules: ['daily'],
      }),
    );
    expect(limited.config.grants).toEqual(['finance']);
    expect(limited.config.schedules).toEqual([]);
    await expect(panel.trade(standard, p, range)).rejects.toMatchObject({ status: 403 });
    await db.roleAssignment.deleteMany({ where: { userId: test.id } });
    await expect(directorScope(db, p, test.id)).rejects.toMatchObject({ status: 403 });
    expect(
      (await orders.list(p, owner, undefined, undefined, 'directory')).people.map((x) => x.id),
    ).not.toContain(test.id);
  } finally {
    await db.$disconnect();
  }
});
