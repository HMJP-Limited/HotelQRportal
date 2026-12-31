import { accessHealth } from './access-health.js';
import { accessReview } from './access-review.js';
import { customGroups, groupEdit } from './custom-groups.js';
import { STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
import { ReportPermissions } from '../reports/report-permissions.js';
import { randomUUID as id } from 'node:crypto';
import { it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { StaffController } from './staff.controller.js';
import { CheckController } from '../restaurant/check.controller.js';
import { myTasks, saveTasks, taskEdit } from './tasks.js';
import { staffPageAccess } from './page-access.js';

it('binds tasks to a current hotel assignment with scoped edits, audit, immediate revocation and no cashier escalation', async () => {
  const db = new PrismaClient();
  try {
    await db
      .$transaction(async (tx) => {
        const p = id(),
          other = id(),
          outlet = id(),
          elsewhere = id(),
          assignment = id();
        const person = (role: string, outletId?: string) => ({
          id: id(),
          name: role,
          email: id() + '@example.invalid',
          propertyId: p,
          roles: [{ role, propertyId: p, outletId }],
        });
        const owner = person('group_admin'),
          user = person('runner', outlet);
        await tx.property.createMany({
          data: [
            { id: p, name: 'Grant QA' },
            { id: other, name: 'Other' },
          ],
        });
        for (const oid of [outlet, elsewhere])
          await tx.outlet.create({
            data: { id: oid, propertyId: p, type: 'restaurant', nameI18n: { en: 'Test' } },
          });
        for (const actor of [owner, user])
          await tx.user.create({
            data: {
              id: actor.id,
              isTestAccount: actor === user,
              name: actor.name,
              email: actor.email,
              propertyId: p,
              roleAssignments: {
                create: { id: actor === owner ? id() : assignment, ...actor.roles[0] },
              },
            },
          });
        const defaults = groupEdit.parse({
          id: null,
          parent: null,
          name: 'Order desk',
          enabled: true,
          revision: 0,
          permissions: ['orders.read', 'orders.executive_report'],
          blocked: [],
          members: [],
          reason: 'Shift duties',
        });
        await expect(customGroups(tx, p, user, defaults)).rejects.toThrow();
        await expect(
          customGroups(tx, p, owner, {
            ...defaults,
            primaryRoles: ['security'],
            members: [assignment],
          }),
        ).rejects.toThrow(/primary roles/);
        const root = await customGroups(tx, p, owner, defaults);
        if (!('id' in root)) throw Error('Expected a new group');
        const child = await customGroups(tx, p, owner, {
          ...defaults,
          parent: root.id,
          name: 'Annex',
          category: 'Others',
          primaryRoles: ['runner'],
          blocked: ['orders.read'],
          permissions: ['split.collect', 'greetings.cards', 'greetings.schedule'],
          members: [assignment],
        });
        if (!('id' in child)) throw Error('Expected a new group');
        const list = await customGroups(tx, p, owner);
        if (!('groups' in list)) throw Error('Expected groups');
        expect(list.groups.find((g) => g.id === child.id)).toMatchObject({
          category: 'Others',
          primaryRoles: ['runner'],
          members: [assignment],
        });
        expect(await myTasks(tx, user)).toEqual([
          {
            propertyId: p,
            outletId: outlet,
            tasks: ['greetings.cards', 'orders.executive_report', 'split.collect'],
          },
        ]);
        await expect(
          customGroups(tx, p, owner, { ...defaults, ...root, parent: child.id }),
        ).rejects.toThrow(/circular/);
        await customGroups(tx, p, owner, { ...defaults, ...root, enabled: false });
        expect(await myTasks(tx, user)).toEqual([]);
        await expect(customGroups(tx, p, owner, { ...defaults, ...root })).rejects.toThrow(
          /changed/,
        );
        const input = taskEdit.parse({
          path: '/kds',
          tasks: ['kitchen.items'],
          role: 'runner',
          userId: user.id,
          assignmentId: assignment,
          outletId: outlet,
          revision: 0,
          reason: 'Cover a station',
        });
        expect(() => taskEdit.parse({ ...input, tasks: ['cashier'] })).toThrow();
        expect(await myTasks(tx, user)).toEqual([]);
        await expect(saveTasks(tx, user, p, input)).rejects.toThrow();
        await expect(saveTasks(tx, owner, other, input)).rejects.toThrow();
        await expect(
          saveTasks(tx, owner, p, { ...input, path: '/finance', tasks: ['finance.read'] }),
        ).rejects.toThrow();
        await expect(saveTasks(tx, owner, p, { ...input, path: '/runner' })).rejects.toThrow();
        await expect(saveTasks(tx, owner, p, { ...input, outletId: elsewhere })).rejects.toThrow();
        await expect(
          saveTasks(tx, owner, p, { ...input, expiresAt: new Date(0).toISOString() }),
        ).rejects.toThrow(/future/);
        await saveTasks(tx, owner, p, {
          ...input,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        });
        await expect(accessReview(tx, user, p, owner.id)).rejects.toThrow();
        await expect(accessHealth(tx, owner, p)).rejects.toThrow();
        const verified = { ...owner, mfaAt: Date.now() };
        await expect(accessHealth(tx, verified, other)).rejects.toThrow();
        const coverage = await accessHealth(tx, verified, p);
        expect(coverage.find((i) => i.id === user.id)?.flags).toContain(
          'Duty expires within 7 days',
        );
        expect(coverage.find((i) => i.id === owner.id)?.flags).toContain('Check MFA enrolment');
        expect(JSON.stringify(coverage)).not.toContain('mfaSecret');
        const review = await accessReview(tx, owner, p, user.id);
        expect(review.access?.entries.some((e) => e.additional)).toBe(true);
        expect(review.history[0].action).toBe('staff.page_access.changed');
        await tx.$executeRaw`update staff_page_grants set task_expiry=jsonb_build_object('kitchen.items','2020-01-01T00:00:00Z') where assignment_id=${assignment}`;
        expect(await myTasks(tx, user)).toEqual([]);
        expect(
          (await staffPageAccess(tx, owner, p, 'standard', '/kds')).assignments[0].tasks,
        ).toEqual([]);
        await tx.$executeRaw`update staff_page_grants set task_expiry='{}' where assignment_id=${assignment}`;

        await expect(saveTasks(tx, owner, p, input)).rejects.toThrow(/changed/);
        const panel = await staffPageAccess(tx, owner, p, 'standard', '/kds');
        expect(panel.assignments[0].tasks).toEqual(['kitchen.items']);
        expect(
          (await staffPageAccess(tx, owner, p, 'standard', '/runner')).assignments[0].tasks,
        ).toEqual([]);
        await expect(staffPageAccess(tx, user, p)).rejects.toThrow();
        for (const view of ['breakfast', 'receipts', 'inventory', 'sku']) {
          const hotel = await staffPageAccess(tx, owner, p, view);
          expect(hotel.groups.map((g) => g.role)).toEqual(STAFF_ACCESS_GROUPS.map((g) => g.role));
        }
        const grants = await myTasks(tx, user);
        const authorize = (
          handler: (...args: never[]) => unknown,
          place: string,
          Class: typeof StaffController | typeof CheckController = StaffController,
        ) =>
          new RolesGuard(new Reflector(), tx as PrismaClient).canActivate({
            getClass: () => Class,
            getHandler: () => handler,
            switchToHttp: () => ({
              getRequest: () => ({
                user: { ...user, grants },
                params: { id: place, outletId: place },
                routeOptions: {
                  url:
                    Class === StaffController
                      ? '/api/v1/staff/outlet/:id/kds'
                      : '/api/v1/staff/outlets/:outletId/checks',
                },
              }),
            }),
          } as unknown as ExecutionContext);
        await expect(authorize(StaffController.prototype.getKds, outlet)).resolves.toBe(true);
        await expect(authorize(StaffController.prototype.getKds, elsewhere)).rejects.toThrow();
        await expect(authorize(StaffController.prototype.acceptOrder, outlet)).rejects.toThrow();
        await expect(
          authorize(CheckController.prototype.pay, outlet, CheckController),
        ).rejects.toThrow();
        await saveTasks(tx, owner, p, {
          ...input,
          path: '/all-orders',
          tasks: ['orders.read'],
          revision: 1,
        });
        await saveTasks(tx, owner, p, { ...input, tasks: [], revision: 2 });
        expect((await myTasks(tx, user))[0].tasks).toEqual(['orders.read']);
        expect(
          await tx.auditLog.count({
            where: { propertyId: p, action: 'staff.page_access.changed' },
          }),
        ).toBe(3);
        const roleId = id();
        await tx.roleAssignment.create({
          data: { id: roleId, propertyId: p, role: 'accountant', userId: user.id },
        });
        const reportEdit = taskEdit.parse({
          ...input,
          path: '/reports',
          tasks: ['reports.finance'],
          role: 'accountant',
          outletId: null,
          assignmentId: roleId,
        });
        await saveTasks(tx, owner, p, reportEdit);
        const reports = new ReportPermissions(tx as PrismaClient);
        const personWithGrant = await reports.actor(user.id);
        expect(reports.rolePacks(personWithGrant, p)).toEqual(['finance', 'payments']);
        expect(reports.rolePacks(personWithGrant, other)).toEqual([]);
        const recipient = {
          propertyId: p,
          packs: ['finance'],
          outletIds: [outlet],
          revokedAt: null,
        };
        await expect(
          reports.recipientScope(personWithGrant, recipient, 'finance', [outlet]),
        ).resolves.toBeUndefined();
        await expect(
          reports.recipientScope(personWithGrant, recipient, 'finance', [elsewhere]),
        ).rejects.toThrow();
        await expect(
          reports.recipientScope(personWithGrant, recipient, 'finance', []),
        ).rejects.toThrow();
        await expect(
          reports.recipientScope(personWithGrant, recipient, 'operations', [outlet]),
        ).rejects.toThrow();
        await expect(
          reports.recipientScope(
            personWithGrant,
            { ...recipient, revokedAt: new Date() },
            'finance',
            [outlet],
          ),
        ).rejects.toThrow();
        await saveTasks(tx, owner, p, { ...reportEdit, tasks: [], revision: 1 });
        expect(reports.rolePacks(await reports.actor(user.id), p)).toEqual([]);
        const greeting = {
          ...reportEdit,
          path: '/greetings',
          tasks: ['greetings.reports' as const],
          revision: 2,
        };
        await saveTasks(tx, owner, p, greeting);
        expect(
          (await reports.actor(user.id)).grants.some((g) => g.tasks.includes('greetings.reports')),
        ).toBe(true);
        await saveTasks(tx, owner, p, { ...greeting, revision: 3, tasks: [] });
        expect(
          (await reports.actor(user.id)).grants.some((g) => g.tasks.includes('greetings.reports')),
        ).toBe(false);
        await tx.outlet.update({ where: { id: outlet }, data: { status: 'inactive' } });
        expect(await myTasks(tx, user)).toEqual([]);
        await tx.roleAssignment.delete({ where: { id: assignment } });
        expect(await myTasks(tx, user)).toEqual([]);
        throw new Error('test-rollback');
      })
      .catch((e) => {
        if (e.message !== 'test-rollback') throw e;
      });
  } finally {
    await db.$disconnect();
  }
});
