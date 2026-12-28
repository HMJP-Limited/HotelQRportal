import { RolesGuard } from './guards/roles.guard.js';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { StaffController } from '../staff/staff.controller.js';
import { ManagerController } from '../manager/manager.controller.js';
import { FinanceController } from '../finance/finance.controller.js';
import { ReportPermissions } from '../reports/report-permissions.js';
import { shiftBoard } from '../manager/staff-shifts.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { beforeAll, afterAll, expect, it } from 'vitest';
import { StaffTeamController } from './staff-team.controller.js';
import { teamScope } from './team-scope.js';
import { OversightController } from '../manager/oversight.controller.js';
import { myTasks, assertGrantOwner } from '../staff/tasks.js';
import { rights } from '../manager/transaction-policy.js';
import { personalAccess } from '../staff/my-access.js';
import { hotelManagerTasks, greetingRights, takesOrders } from '@hotelqr/contracts';

const db = new PrismaClient();
const p = randomUUID(),
  o = randomUUID(),
  other = randomUUID();
const team = new StaffTeamController(
  db,
  {} as never,
  { verifyStepUp: (t: string) => t === 'ok' } as never,
  {} as never,
);
const reports = new OversightController(db, {} as never, {} as never);
async function staff(role: string, outletId?: string, scope = 'property') {
  const roles = [{ propertyId: p, role, outletId }];
  const { id, name, email, updatedAt, roleAssignments } = await db.user.create({
    data: {
      name: role,
      propertyId: p,
      email: randomUUID() + '@example.invalid',
      roleAssignments: { create: { ...roles[0], scope } },
    },
    include: { roleAssignments: true },
  });
  return { id, name, email, propertyId: p, roles, updatedAt, assignment: roleAssignments[0].id };
}
beforeAll(async () => {
  await db.property.create({ data: { id: p, name: 'Management QA' } });
  await db.outlet.createMany({
    data: [o, other].map((id) => ({ id, propertyId: p, type: 'restaurant', nameI18n: { en: id } })),
  });
});
afterAll(async () => {
  await db.staffShift.deleteMany({ where: { propertyId: p } });
  await db.roleAssignment.deleteMany({ where: { propertyId: p } });
  await db.user.deleteMany({ where: { propertyId: p } });
  await db.outlet.deleteMany({ where: { propertyId: p } });
  await db.property.delete({ where: { id: p } });
  await db.$disconnect();
});
it('limits hotel-wide oversight to the current hotel without granting financial release, tax or settings', async () => {
  const gm = await staff('hotel_manager');
  const grants = await myTasks(db, gm);
  expect(grants).toHaveLength(1);
  expect(grants[0].tasks).toEqual(hotelManagerTasks);
  expect(await reports.access(gm, p)).toMatchObject({
    team: true,
    transactions: true,
    god: true,
    tax: false,
    archive: false,
  });
  await expect(reports.access(gm, randomUUID())).rejects.toThrow();
  await expect(assertGrantOwner(db, gm, p)).rejects.toMatchObject({ status: 403 });
  expect(takesOrders({ ...gm, grants }, p)).toBe(false);
  expect(greetingRights({ ...gm, grants }, p)).toHaveLength(15);
  for (const id of [o, other])
    expect((await rights(db, gm, p, id)).filter((r) => r.allowed)).toEqual([]);
  const access = (await personalAccess(db, gm)).properties[0];
  expect(access.outlets).toHaveLength(2);
  expect(access.entries.filter((r) => r.area === 'General Manager')).toHaveLength(
    hotelManagerTasks.length,
  );
  expect(access.entries.filter((r) => r.additional)).toHaveLength(0);
  expect(await myTasks(db, { ...gm, lockedStation: 'kitchen' })).toEqual([]);
  expect(await myTasks(db, await staff('hotel_manager', o, 'outlet'))).toEqual([]);
  expect(await myTasks(db, await staff('hotel_manager', undefined, 'unassigned'))).toEqual([]);
  expect(await myTasks(db, await staff('supervisor'))).toEqual([]);
});
it('requires MFA and protects peers, executives, financial administrators, test controls and cross-hotel users', async () => {
  const gm = await staff('hotel_manager'),
    worker = await staff('runner', o);
  const scope = teamScope(gm.roles, p);
  expect(() => teamScope(gm.roles, p, true)).toThrow();
  expect(() => teamScope(gm.roles, randomUUID())).toThrow();
  expect(() => teamScope([{ role: 'hotel_manager', propertyId: p, outletId: o }], p)).toThrow();
  const edit = {
    action: 'assignment' as const,
    assignment: worker.assignment,
    role: 'supervisor',
    outletId: null,
    updatedAt: worker.updatedAt.toISOString(),
  };
  await expect(team.manage(gm, p, worker.id, edit)).rejects.toThrow();
  for (const role of [
    'group_admin',
    'property_admin',
    'director',
    'ceo',
    'hotel_manager',
    'accountant',
  ]) {
    expect(() => scope.checkGrant(role, null)).toThrow();
    await expect(team.manage(gm, p, worker.id, { ...edit, role }, 'ok')).rejects.toThrow();
    const target = await staff(role);
    await expect(
      team.manage(
        gm,
        p,
        target.id,
        { ...edit, assignment: target.assignment, updatedAt: target.updatedAt.toISOString() },
        'ok',
      ),
    ).rejects.toThrow();
  }
  await team.manage(gm, p, worker.id, edit, 'ok');
  expect(
    (await db.roleAssignment.findUniqueOrThrow({ where: { id: worker.assignment } })).role,
  ).toBe('supervisor');
});
it('checks the actual endpoint decorators for permitted reads and denied writes', async () => {
  const gm = await staff('hotel_manager'),
    grants = await myTasks(db, gm);
  const guard = new RolesGuard(new Reflector(), db);
  const check = (handler: unknown, path: string, id?: string, propertyId = p) => {
    const req = {
      user: { ...gm, grants },
      routeOptions: { url: '/api/v1/' + path },
      params: { id },
      query: { propertyId },
      headers: {},
    };
    return guard.canActivate({
      getClass: () => class Test {},
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext);
  };
  const m = ManagerController.prototype,
    s = StaffController.prototype,
    f = FinanceController.prototype;
  await expect(check(m.getAnalytics, 'staff/property/:id/analytics', p)).resolves.toBe(true);
  await expect(check(m.getLiveBoard, 'staff/property/:id/live', p)).resolves.toBe(true);
  await expect(
    check(m.getAnalytics, 'staff/property/:id/analytics', randomUUID()),
  ).rejects.toMatchObject({ status: 403 });
  await expect(check(s.getKds, 'staff/outlet/:id/kds', o)).resolves.toBe(true);
  await expect(check(s.getReadyQueue, 'staff/outlet/:id/ready-queue', other)).resolves.toBe(true);
  await expect(check(f.dashboard, 'admin/finance/dashboard')).resolves.toBe(true);
  await expect(
    check(f.dashboard, 'admin/finance/dashboard', undefined, randomUUID()),
  ).rejects.toMatchObject({ status: 403 });
  for (const handler of [
    m.approve,
    m.requestAction,
    m.reject,
    s.acceptOrder,
    s.setDaypartOverride,
    f.submitExpense,
    f.decideExpense,
  ]) {
    await expect(check(handler, 'staff/property/:id', p)).rejects.toMatchObject({ status: 403 });
  }
  const service = new ReportPermissions(db);
  expect(service.rolePacks({ ...gm, grants }, p)).toEqual([
    'operations',
    'products',
    'finance',
    'payments',
  ]);
  await expect(service.owner(gm, p)).rejects.toMatchObject({ status: 403 });
});
it('keeps peers and protected assignments out of shift decisions', async () => {
  const gm = await staff('hotel_manager');
  for (const role of [
    'hotel_manager',
    'accountant',
    'ceo',
    'director',
    'group_admin',
    'supervisor',
  ]) {
    const agent = await staff(role);
    await db.staffShift.create({
      data: {
        userId: agent.id,
        origin: 'staff_login',
        createdBy: gm.id,
        propertyId: p,
        role,
        startsAt: new Date(Date.now() - 60000),
        endsAt: new Date(Date.now() + 60000),
      },
    });
  }
  const board = await shiftBoard(db, p, gm, {});
  expect(board.rows.filter((r) => r.canManage).map((r) => r.staff)).toEqual(['supervisor']);
});
