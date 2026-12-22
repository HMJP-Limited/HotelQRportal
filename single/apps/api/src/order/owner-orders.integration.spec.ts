import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { OwnerOrdersController } from './owner-orders.js';
import type { OrderService } from './order.service.js';
import type { AuthService } from '../auth/auth.service.js';

it.each([false, true])(
  'keeps conversions, limits and dispute resolution scoped to the named people (staff order: %s)',
  async (staff) => {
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
          taxMinor: 0,
          serviceChargeMinor: 0,
        },
      });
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
      await service.change(p, manager, linked);
      expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        number: order.number,
        dailyNumber: order.dailyNumber,
        paymentMethod: 'owner_internal',
        trackCashCollection: false,
      });
      expect(
        await db.auditLog.findFirstOrThrow({
          where: { targetId: order.id, action: 'order.converted_to_owner' },
        }),
      ).toMatchObject({
        actorId: manager.id,
        reason: linked.reason,
        before: { method: 'manual_pos' },
        after: { method: 'owner_internal', beneficiary: director.id },
      });
      expect(await db.order.count({ where: { propertyId: p } })).toBe(1);
      await expect(service.convertible(p, manager, order.number)).rejects.toThrow();
      await service.change(p, manager, linked);
      expect((await service.list(p, other)).entries).toHaveLength(0);
      const rows = (await service.list(p, director, undefined, undefined, 'inbox')).entries;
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
      await service.change(p, director, decision);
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
    } finally {
      await db.$executeRaw`DELETE FROM owner_orders WHERE property_id=${p}`;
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
