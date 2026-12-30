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
      const lead = ['hotel_manager', 'manager', 'property_admin', 'group_admin'].includes(role);
      if (lead || role === 'director' || role === 'accountant') {
        expect((await team.list(actor, propertyId)).readOnly).toBe(!lead);
        if (
          !isTestAccount &&
          (role === 'manager' || role === 'director' || role === 'accountant')
        ) {
          const report = await team.report(actor, propertyId, 'full', id);
          expect(report.people[0]?.id).toBe(id);
          expect(report.history).toBe(role !== 'accountant');
          expect(report.shifts.length).toBe(role === 'director' ? 0 : 1);
          expect(
            await db.auditLog.count({
              where: { propertyId, actorId: id, action: 'staff.team.report' },
            }),
          ).toBe(1);
        }
      } else await expect(team.list(actor, propertyId)).rejects.toMatchObject({ status: 403 });
      const board = shiftBoard(db, propertyId, actor, { page: 1 });
      if (lead || role === 'supervisor' || role === 'accountant' || role === 'director')
        await expect(board).resolves.toMatchObject({
          day: expect.any(String),
          rows: expect.any(Array),
        });
      else await expect(board).rejects.toMatchObject({ status: 403 });
      return { entries: data.properties[0]!.entries, access };
    }
    expect(await profile(true)).toEqual(await profile(false));
  },
);

it('keeps delegated directory views at the assigned outlet and protects contact details and actions', async () => {
  const { id: outletId } = await db.outlet.findFirstOrThrow({ where: { propertyId } });
  const person = async (role: string) => {
    const { id } = await db.user.create({
      data: {
        name: 'Scoped ' + role,
        email: randomUUID() + '@example.invalid',
        propertyId,
        roleAssignments: { create: { propertyId, role, outletId, scope: 'outlet' } },
      },
    });
    return reloadActor(db, id);
  };
  const waiter = await person('waiter');
  const target = await person('cashier');
  const actor = { ...waiter, grants: [{ propertyId, outletId, tasks: ['team.read' as const] }] };
  expect((await oversight.access(waiter, propertyId)).team).toBe(false);
  expect((await oversight.access(actor, propertyId)).team).toBe(true);
  await expect(team.report(actor, propertyId, 'directory')).rejects.toMatchObject({ status: 403 });
  const exportActor = {
    ...actor,
    grants: [{ propertyId, outletId, tasks: ['team.read' as const, 'team.export' as const] }],
  };
  const report = await team.report(exportActor, propertyId, 'full', target.id);
  expect(report.history).toBe(false);
  expect(report.logins).toEqual([]);
  expect(report.people[0]).not.toHaveProperty('email', target.email);
  await expect(team.report(exportActor, propertyId, 'full', randomUUID())).rejects.toMatchObject({
    status: 403,
  });
  const view = await team.list(actor, propertyId);
  expect(view.staff.map((r) => r.id).sort()).toEqual([waiter.id, target.id].sort());
  expect(
    view.staff.every((r) => !r.editable && !r.email && !r.phone && !r.lastAuthenticatedAt),
  ).toBe(true);
  expect(view.roles).toEqual([]);
  expect(view.canTest).toBe(false);
  await expect(team.list(actor, propertyId, 'true')).rejects.toMatchObject({ status: 403 });
  await expect(
    team.resend(actor, propertyId, target.id, {
      email: target.email,
      invitedAt: new Date().toISOString(),
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    team.manage(actor, propertyId, target.id, {
      action: 'status',
      updatedAt: new Date().toISOString(),
      reason: 'Testing directory access',
      status: 'inactive',
    }),
  ).rejects.toMatchObject({ status: 403 });
});
