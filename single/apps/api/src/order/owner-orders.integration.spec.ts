import { creditWindow } from './shift-credit.js';
import { executiveLinks, requestNotices } from './executive-display.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { OwnerOrdersController } from './owner-orders.js';
import type { OrderService } from './order.service.js';
import type { AuthService } from '../auth/auth.service.js';

it.each([
  { staff: false, direct: false },
  { staff: true, direct: false },
  { staff: false, direct: true },
  { staff: true, direct: true },
])(
  'keeps conversions, limits and dispute resolution scoped to the named people (staff order: $staff, admin conversion: $direct)',
  async ({ staff, direct }) => {
    const db = new PrismaClient(),
      p = randomUUID(),
      site = randomUUID();
    const service = new OwnerOrdersController(
      db,
      {} as OrderService,
      { verifyStepUp: (token: string) => token === 'verified' } as AuthService,
    );
    const actor = (role: string) => ({
      id: randomUUID(),
      email: randomUUID() + '@example.invalid',
      name: role,
      propertyId: p,
      roles: [{ role, propertyId: p }],
    });
    const owner = actor('group_admin'),
      manager = actor('manager'),
      director = actor('waiter'),
      other = actor('waiter');
    const users = [owner, manager, director, other],
      id = randomUUID(),
      guest = randomUUID();
    try {
      await db.property.create({ data: { id: p, name: 'Owner QA', baseCurrency: 'NGN' } });
      await db.outlet.create({
        data: { id: site, propertyId: p, type: 'restaurant', nameI18n: { en: 'QA' } },
      });
      for (const u of users)
        await db.user.create({
          data: {
            id: u.id,
            email: u.email,
            name: u.name,
            propertyId: p,
            passwordHash: 'disabled',
            roleAssignments: { create: { propertyId: p, role: u.name, scope: 'hotel' } },
          },
        });
      await db.guestSession.create({
        data: {
          id: guest,
          outletId: site,
          qrToken: staff ? 'staff-assisted' : 'test-guest',
          signedTokenHash: randomUUID(),
        },
      });
      const order = await db.order.create({
        data: {
          propertyId: p,
          outletId: site,
          guestSessionId: guest,
          createdByStaff: staff ? other.id : null,
          number: randomUUID(),
          paymentMethod: 'manual_pos',
          subtotalMinor: 50000,
          totalMinor: 50000,
          taxMinor: 3488,
          appliedVatRate: '0.075',
          serviceChargeMinor: 0,
        },
      });
      if (staff && !direct) {
        const created = new Date(Date.now() - 86400000),
          snapshot = {
            draft: { items: [{}] },
            lines: [{ name: 'Soup', qty: 1 }],
            destination: 'Pickup',
            outlet: 'QA',
          };
        await db.$executeRaw`insert into owner_orders(id,property_id,outlet_id,creator,beneficiary,state,amount,snapshot,history,created)
          values (${id},${p},${site},${other.id},${director.id},'requested',50000,${JSON.stringify(snapshot)}::jsonb,'[]',${created})`;
        const windows = [{ outletId: site, start: created, end: new Date(+created + 60000) }];
        expect(await requestNotices(db, p, [site], { creator: other.id, windows })).toMatchObject([
          { executiveDecision: 'NOT YET APPROVED', executiveRequestedAt: created },
        ]);
        expect(await requestNotices(db, p, [site], { creator: director.id })).toEqual([]);
        expect(await requestNotices(db, p, [site], { station: 'hot' })).toEqual([]);
        await db.$executeRaw`update owner_orders set state='rejected' where id=${id}`;
        expect(await requestNotices(db, p, [site], {})).toMatchObject([
          { executiveDecision: 'DECLINED' },
        ]);
        await db.$executeRaw`update owner_orders set state='approved',order_id=${order.id} where id=${id}`;
        expect(await requestNotices(db, p, [site], {})).toEqual([]);
        expect((await executiveLinks(db, p, [order.id])).get(order.id)).toMatchObject({
          executiveDecision: 'APPROVED',
          executiveRequestedAt: created,
        });
        const inShift = async (at: Date) =>
          db.order.count({
            where: { id: order.id, AND: await creditWindow(db, p, at, new Date(+at + 60000)) },
          });
        expect(await inShift(created)).toBe(1);
        expect(await inShift(order.placedAt!)).toBe(0);
        await db.$executeRaw`delete from owner_orders where id=${id}`;
      }
      const policy = {
        action: 'policy' as const,
        revision: 0,
        perOrder: 50000,
        daily: 50000,
        directors: [director.id],
      };
      const convert = {
        action: 'convert' as const,
        guestOrder: order.id,
        ...(staff ? { financialRevision: 1 } : {}),
        id,
        expected: 50000,
        purpose: 'Personal meal' as const,
        beneficiary: owner.id,
        occasion: '',
        reason: 'Verbal instruction',
        guests: 1,
      };
      await expect(service.change(p, manager, convert)).rejects.toThrow(/disabled/);
      if (direct) {
        expect((await service.list(p, owner, undefined, undefined, 'directory')).people).toEqual([
          expect.objectContaining({ id: owner.id }),
        ]);
        const scoped = {
          ...owner,
          roles: [{ role: 'group_admin', propertyId: p, outletId: site }],
        };
        expect((await service.list(p, scoped, undefined, undefined, 'directory')).people).toEqual(
          [],
        );
        await expect(service.change(p, scoped, convert)).rejects.toThrow();
        await expect(
          service.change(p, { ...other, roles: owner.roles }, convert),
        ).rejects.toThrow();
        await expect(service.change(p, owner, { ...convert, expected: 1 })).rejects.toThrow(
          /changed/,
        );
        await expect(
          service.change(p, owner, { ...convert, beneficiary: other.id }),
        ).rejects.toThrow();
        await db.payment.create({
          data: {
            orderId: order.id,
            provider: 'hotel_manual',
            method: 'manual_pos',
            providerRef: randomUUID(),
            idempotencyKey: randomUUID(),
            status: 'captured',
            amountMinor: 1,
            currency: 'NGN',
          },
        });
        await expect(service.change(p, owner, convert)).rejects.toThrow(/unpaid/);
        await db.payment.deleteMany({ where: { orderId: order.id } });
        await service.change(p, owner, convert);
        await service.change(p, owner, convert);
        const inbox = (await service.list(p, owner, undefined, undefined, 'inbox')).entries;
        expect(await service.list(p, owner, undefined, undefined, 'history')).toMatchObject({
          canReport: true,
          canBenefit: true,
          entries: [expect.objectContaining({ inReportScope: true })],
        });
        expect(inbox).toHaveLength(1);
        expect(inbox[0]).toMatchObject({
          mine: true,
          own: true,
          state: 'released',
          order: order.id,
          actions: expect.arrayContaining(['confirm', 'personal', 'reject']),
        });
        expect(inbox[0]!.history).toEqual([
          expect.objectContaining({
            actor: owner.id,
            authority: 'group_admin',
            reason: convert.reason,
          }),
        ]);
        await expect(
          db.$executeRaw`UPDATE owner_orders SET snapshot=snapshot - 'adminCreator' WHERE id=${id}`,
        ).rejects.toThrow(/owner_orders_creator_check/);
        const decision = {
          action: 'decide' as const,
          id,
          revision: 1,
          decision: 'confirm' as const,
        };
        await expect(service.change(p, manager, decision)).rejects.toThrow();
        if (staff) {
          await service.change(p, owner, {
            ...decision,
            decision: 'reject',
            reason: 'Wrong person',
          });
          expect((await service.list(p, owner)).entries[0]!.actions).toEqual(
            expect.arrayContaining(['stop', 'cover', 'waste']),
          );
          await service.change(p, owner, {
            ...decision,
            decision: 'cover',
            revision: 2,
            reason: 'Checked with kitchen',
          });
        } else await service.change(p, owner, decision);
        await expect(service.change(p, owner, decision)).rejects.toThrow(/changed/);
        expect((await service.list(p, owner)).entries[0]).toMatchObject({
          state: 'approved',
          closing: false,
        });
        expect(await db.payment.count({ where: { orderId: order.id } })).toBe(0);
        expect(
          await db.auditLog.findFirstOrThrow({
            where: { targetId: order.id, action: 'order.converted_to_owner' },
          }),
        ).toMatchObject({
          actorId: owner.id,
          after: { authorizedByAdmin: true, beneficiary: owner.id },
        });
        return;
      }
      await expect(service.change(p, manager, policy, 'verified')).rejects.toThrow();
      await expect(service.change(p, owner, policy)).rejects.toThrow();
      await service.change(p, owner, policy, 'verified');
      await expect(service.change(p, owner, policy, 'verified')).rejects.toThrow(/Refresh/);
      const linked = { ...convert, beneficiary: director.id };
      expect(await service.convertible(p, manager, order.number)).toMatchObject({
        id: order.id,
        dailyNumber: '0001',
        financialRevision: 1,
        totalMinor: 50000,
      });
      for (const role of ['manager', 'property_admin', 'group_admin']) {
        const scoped = {
          ...manager,
          roles: [{ role, propertyId: p, outletId: role === 'manager' ? site : null }],
        };
        await expect(service.convertible(p, scoped, order.number)).resolves.toMatchObject({
          id: order.id,
        });
      }
      const cashier = { ...other, roles: [{ role: 'cashier', propertyId: p, outletId: site }] };
      await expect(service.convertible(p, cashier, order.number)).rejects.toThrow(/cannot/);
      await expect(service.change(p, cashier, linked)).rejects.toThrow(/cannot/);
      const otherOutlet = {
        ...manager,
        roles: [{ propertyId: p, role: 'manager', outletId: randomUUID() }],
      };
      await expect(service.convertible(p, otherOutlet, order.number)).rejects.toThrow();
      await expect(service.change(p, otherOutlet, linked)).rejects.toThrow();
      await expect(service.change(p, other, linked)).rejects.toThrow();
      await expect(
        service.change(p, manager, { ...linked, beneficiary: manager.id }),
      ).rejects.toThrow();
      await expect(service.change(p, manager, { ...linked, financialRevision: 2 })).rejects.toThrow(
        /changed/,
      );
      if (staff) {
        await expect(
          service.change(p, manager, { ...linked, financialRevision: undefined }),
        ).rejects.toThrow(/changed/);
        await db.payment.create({
          data: {
            orderId: order.id,
            provider: 'hotel_manual',
            method: 'manual_pos',
            providerRef: randomUUID(),
            idempotencyKey: randomUUID(),
            status: 'captured',
            amountMinor: 1,
            currency: 'NGN',
          },
        });
        await expect(service.change(p, manager, linked)).rejects.toThrow(/unpaid/);
        await db.payment.deleteMany({ where: { orderId: order.id } });
        await db.auditLog.create({
          data: {
            propertyId: p,
            targetType: 'order',
            targetId: order.id,
            action: 'pos.amount.requested',
            actorId: manager.id,
            actorType: 'staff',
            after: { key: 'QA' },
          },
        });
        await expect(service.change(p, manager, linked)).rejects.toThrow(/outstanding/);
        await db.auditLog.create({
          data: {
            propertyId: p,
            targetType: 'order',
            targetId: order.id,
            action: 'pos.terminal.final',
            actorId: manager.id,
            actorType: 'staff',
            after: { key: 'QA' },
          },
        });
      }
      const limit = {
        action: 'monthlyCap' as const,
        user: director.id,
        revision: 1,
        limit: 49999,
        reason: 'Verify cap',
      };
      await expect(service.change(p, manager, limit, 'verified')).rejects.toThrow();
      await expect(service.change(p, owner, limit)).rejects.toThrow();
      await service.change(p, owner, limit, 'verified');
      await expect(service.change(p, manager, linked)).rejects.toThrow(/Monthly executive cap/);
      await service.change(p, owner, { ...limit, revision: 2, limit: 50000 }, 'verified');
      await service.change(p, manager, linked);
      expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        number: order.number,
        dailyNumber: order.dailyNumber,
        paymentMethod: 'owner_internal',
        trackCashCollection: false,
        taxMinor: 0,
        appliedVatRate: '0',
      });
      expect(
        await db.auditLog.findFirstOrThrow({
          where: { targetId: order.id, action: 'order.converted_to_owner' },
        }),
      ).toMatchObject({
        actorId: manager.id,
        reason: linked.reason,
        before: { method: 'manual_pos', taxMinor: 3488, appliedVatRate: '0.075' },
        after: { method: 'owner_internal', beneficiary: director.id, taxMinor: 0 },
      });
      expect(await db.order.count({ where: { propertyId: p } })).toBe(1);
      await expect(service.convertible(p, manager, order.number)).rejects.toThrow();
      await service.change(p, manager, linked);
      expect((await service.list(p, other)).entries).toHaveLength(0);
      const rows = (await service.list(p, director, undefined, undefined, 'inbox')).entries;
      expect(await service.list(p, director, undefined, undefined, 'history')).toMatchObject({
        canReport: false,
        canBenefit: true,
        entries: expect.arrayContaining([
          expect.objectContaining({ inReportScope: false, mine: true }),
        ]),
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ order: order.id, state: 'released', amount: 50000 });
      const decision = {
        action: 'decide' as const,
        id,
        revision: 1,
        decision: 'reject' as const,
        reason: 'Wrong table',
      };
      await expect(service.change(p, other, decision)).rejects.toThrow();
      expect((await service.list(p, owner)).entries[0]!.actions).toContain('reject');
      expect((await service.list(p, manager)).entries[0]!.actions).not.toContain('reject');
      await service.change(p, staff ? director : owner, decision);
      await expect(service.change(p, director, decision)).rejects.toThrow(/changed/);
      expect((await service.list(p, director)).entries[0]).toMatchObject({
        state: 'disputed',
        closing: true,
      });
      await service.change(p, owner, {
        ...decision,
        decision: 'stop',
        revision: 2,
        reason: 'Kitchen acknowledged stop',
      });
      expect((await service.list(p, director)).entries[0]).toMatchObject({
        state: 'cancelled',
        closing: false,
      });
      expect((await service.list(p, director)).entries[0]!.history).toHaveLength(3);
      expect(await db.payment.count({ where: { orderId: order.id } })).toBe(0);
      const move = {
        ...decision,
        revision: 3,
        decision: 'reassign' as const,
        beneficiary: owner.id,
      };
      await expect(service.change(p, manager, move)).rejects.toThrow();
      await service.change(p, owner, move);
      await expect(service.change(p, owner, move)).rejects.toThrow(/changed/);
      const changed = (await service.list(p, owner, undefined, undefined, 'history')).entries[0]!;
      expect(changed).toMatchObject({
        state: 'cancelled',
        order: order.id,
        beneficiaryId: owner.id,
        amount: 50000,
      });
      expect(changed.history.at(-1)).toMatchObject({
        from: director.id,
        to: owner.id,
        actor: owner.id,
        reason: move.reason,
      });
      await service.change(p, owner, { ...limit, revision: 3, limit: null }, 'verified');
      const control = {
        action: 'account' as const,
        user: owner.id,
        operation: 'disable' as const,
        revision: 4,
        reason: 'Pause benefit',
      };
      await expect(service.change(p, owner, control)).rejects.toThrow();
      await expect(service.change(p, manager, control, 'verified')).rejects.toThrow();
      await service.change(p, owner, control, 'verified');
      expect((await service.list(p, owner)).people.some((person) => person.id === owner.id)).toBe(
        false,
      );
      await service.change(p, owner, { ...control, operation: 'enable', revision: 5 }, 'verified');
      expect((await service.list(p, owner)).people.some((person) => person.id === owner.id)).toBe(
        true,
      );
      await service.change(p, owner, { ...control, operation: 'remove', revision: 6 }, 'verified');
      expect((await service.list(p, owner)).entries[0]!.beneficiaryId).toBe(owner.id);
    } finally {
      await db.$executeRaw`DELETE FROM owner_orders WHERE property_id=${p}`;
      await db.$executeRaw`DELETE FROM executive_monthly_caps WHERE property_id=${p}`;
      await db.$executeRaw`DELETE FROM owner_order_policy WHERE property_id=${p}`;
      await db.orderEvent.deleteMany({ where: { order: { propertyId: p } } });
      await db.payment.deleteMany({ where: { order: { propertyId: p } } });
      await db.order.deleteMany({ where: { propertyId: p } });
      await db.guestSession.deleteMany({ where: { id: guest } });
      await db.roleAssignment.deleteMany({ where: { propertyId: p } });
      await db.user.deleteMany({ where: { propertyId: p } });
      await db.outlet.deleteMany({ where: { propertyId: p } });
      await db.property.deleteMany({ where: { id: p } });
      await db.$disconnect();
    }
  },
);
