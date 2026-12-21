import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { OwnerOrdersController } from './owner-orders.js';
import type { OrderService } from './order.service.js';
import type { AuthService } from '../auth/auth.service.js';

it('keeps QR conversions, exposure limits and dispute resolution scoped to the named people', async () => {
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
      data: { id: guest, outletId: site, qrToken: 'test-guest', signedTokenHash: randomUUID() },
    });
    const order = await db.order.create({
      data: {
        propertyId: p,
        outletId: site,
        guestSessionId: guest,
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
    await service.change(p, manager, linked);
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
    await db.order.deleteMany({ where: { propertyId: p } });
    await db.guestSession.deleteMany({ where: { id: guest } });
    await db.roleAssignment.deleteMany({ where: { propertyId: p } });
    await db.user.deleteMany({ where: { propertyId: p } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
