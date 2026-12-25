import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { StaffTeamController } from './staff-team.controller.js';
import { personalAccess } from '../staff/my-access.js';
import { shiftHistory } from '../reports/shift-reports.js';
import { shiftBoard } from '../manager/staff-shifts.js';
import { reloadActor } from '../manager/transaction-policy.js';
import { OversightController } from '../manager/oversight.controller.js';

const db = new PrismaClient();
const propertyId = randomUUID();
const team = new StaffTeamController(db, {} as never, {} as never, {} as never);
const oversight = new OversightController(db, {} as never, {} as never);
beforeAll(async () => {
  await db.property.create({
    data: { id: propertyId, name: 'Access parity', timeZone: 'Africa/Lagos' },
  });
  await db.outlet.create({ data: { propertyId, type: 'restaurant', nameI18n: { en: 'Cafe' } } });
});
afterAll(async () => {
  await db.staffShift.deleteMany({ where: { propertyId } });
  await db.roleAssignment.deleteMany({ where: { propertyId } });
  await db.user.deleteMany({ where: { propertyId } });
  await db.outlet.deleteMany({ where: { propertyId } });
  await db.property.delete({ where: { id: propertyId } });
  await db.$disconnect();
});
it.each(STAFF_ACCESS_GROUPS)(
  'keeps $role permissions consistent for regular and LIVE TEST staff',
  async ({ role }) => {
    async function profile(isTestAccount: boolean) {
      const id = randomUUID();
      await db.user.create({
        data: {
          id,
          propertyId,
          isTestAccount,
          name: role,
          email: id + '@example.invalid',
          roleAssignments: { create: { propertyId, role, scope: 'property' } },
        },
      });
      const actor = await reloadActor(db, id);
      const data = await personalAccess(db, actor);
      const access = await oversight.access(actor, propertyId);
      if (role !== 'director' && role !== 'group_admin') {
        await db.staffShift.create({
          data: {
            propertyId,
            role,
            userId: id,
            createdBy: id,
            origin: 'staff_login',
            startsAt: new Date(Date.now() - 60000),
            endsAt: new Date(Date.now() + 60000),
          },
        });
        const history = await shiftHistory(db, propertyId, id, { employee: id });
        expect(history.count).toBe(1);
      }
      const lead = ['manager', 'property_admin', 'group_admin'].includes(role);
      if (lead || role === 'director') {
        expect((await team.list(actor, propertyId)).readOnly).toBe(role === 'director');
      } else await expect(team.list(actor, propertyId)).rejects.toMatchObject({ status: 403 });
      const board = shiftBoard(db, propertyId, actor, { page: 1 });
      if (lead) await expect(board).resolves.toBeDefined();
      else await expect(board).rejects.toMatchObject({ status: 403 });
      return { entries: data.properties[0]!.entries, access };
    }
    expect(await profile(true)).toEqual(await profile(false));
  },
);
