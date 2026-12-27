import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect, afterAll } from 'vitest';
import { StaffTeamController } from './staff-team.controller.js';
import { reloadActor } from '../manager/transaction-policy.js';
import { commit, selectSales } from '../manager/sales-retirement.js';

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

it('isolates test periods, preserves credentials and payments, and archives only reviewed test sales', async () => {
  const p = randomUUID(),
    outletId = randomUUID();
  await db.property.create({ data: { id: p, name: 'Live test QA', timeZone: 'Africa/Lagos' } });
  await db.outlet.create({
    data: { id: outletId, propertyId: p, type: 'restaurant', nameI18n: { en: 'Kitchen' } },
  });
  async function actor(role: string) {
    const u = await db.user.create({
      data: {
        name: role,
        email: randomUUID() + '@example.invalid',
        propertyId: p,
        passwordHash: randomUUID(),
        roleAssignments: { create: { propertyId: p, role } },
      },
    });
    return { ...(await reloadActor(db, u.id)), name: role };
  }
  const owner = await actor('group_admin'),
    manager = await actor('manager'),
    other = await actor('group_admin'),
    person = await actor('cashier'),
    id = person.id;
  const controller = new StaffTeamController(
    db,
    {} as never,
    { verifyStepUp: (token: string) => token === 'verified' } as never,
    {} as never,
  );
  const badge = await db.staffBadge.create({
    data: {
      userId: id,
      label: 'QA',
      createdBy: owner.id,
      tokenHash: randomUUID(),
      pinHash: randomUUID(),
    },
  });
  const session = await db.staffRefreshSession.create({
    data: {
      userId: id,
      tokenHash: randomUUID(),
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const identity = () =>
    db.user.findUniqueOrThrow({ where: { id }, include: { roleAssignments: true } });
  const original = await identity();
  const conversion = {
    action: 'convert' as const,
    toTest: true,
    reviewed: true as const,
    reason: 'Check staff workflow',
    updatedAt: original.updatedAt.toISOString(),
  };
  const proof = 'verified';
  await expect(controller.manage(manager, p, id, conversion, proof)).rejects.toMatchObject({
    status: 403,
  });
  await expect(controller.manage(owner, p, other.id, conversion, proof)).rejects.toMatchObject({
    status: 403,
  });
  await expect(controller.manage(owner, p, id, conversion)).rejects.toMatchObject({ status: 403 });
  const sale = async (event = false) => {
    const o = await db.order.create({
      data: {
        number: randomUUID(),
        propertyId: p,
        outletId,
        createdByStaff: event ? null : id,
        placedAt: new Date(Date.now() - 7200000),
        paymentMethod: 'manual_pos',
        totalMinor: 50000,
        subtotalMinor: 50000,
        taxMinor: 0,
        serviceChargeMinor: 0,
      },
    });
    if (event)
      await db.orderEvent.create({
        data: { orderId: o.id, revision: 1, actorType: 'staff', actorId: id, toStatus: 'placed' },
      });
    await db.payment.create({
      data: {
        orderId: o.id,
        provider: 'hotel_manual',
        method: 'manual_pos',
        currency: 'NGN',
        amountMinor: 50000,
        idempotencyKey: randomUUID(),
        status: 'captured',
        paidAt: new Date(),
      },
    });
    return o.id;
  };
  const first = await sale();
  await controller.manage(owner, p, id, conversion, proof);
  const changed = await identity();
  expect(changed.isTestAccount).toBe(true);
  expect(
    (await db.staffRefreshSession.findUniqueOrThrow({ where: { id: session.id } })).revokedAt,
  ).toBeTruthy();
  const test = await sale(),
    byEvent = await sale(true);
  await controller.manage(
    owner,
    p,
    id,
    { ...conversion, toTest: false, updatedAt: changed.updatedAt.toISOString() },
    proof,
    'true',
  );
  await expect(controller.manage(owner, p, id, conversion, proof)).rejects.toMatchObject({
    status: 409,
  });
  const final = await identity();
  expect(final).toMatchObject({
    isTestAccount: false,
    roleAssignments: original.roleAssignments,
    passwordHash: original.passwordHash,
    authVersion: original.authVersion + 2,
  });
  expect(await db.staffBadge.findUnique({ where: { id: badge.id } })).toEqual(badge);
  expect(await controller.conversions(owner, p)).toHaveLength(2);
  await expect(controller.conversions(manager, p)).rejects.toMatchObject({ status: 403 });
  const last = await sale();
  const zone = 'Africa/Lagos';
  const filters = {
    state: 'active' as const,
    origin: 'test' as const,
    until: new Date().toISOString().slice(0, 16),
  };
  const sales = await selectSales(db, p, zone, filters);
  expect(sales.map((r) => r.id).sort()).toEqual([test, byEvent].sort());
  expect(
    (await selectSales(db, p, zone, { ...filters, origin: 'regular' })).map((r) => r.id).sort(),
  ).toEqual([first, last].sort());
  const rows = sales.map(({ id, stamp }) => ({ id, stamp }));
  await db.$transaction((tx) =>
    commit(tx, p, owner, {
      mode: 'retire',
      criteria: filters,
      label: 'QA test',
      reviewed: true,
      exceptions: true,
      reason: 'Reviewed isolated QA',
      rows,
    }),
  );
  expect(await selectSales(db, p, zone, filters)).toHaveLength(0);
  expect((await selectSales(db, p, zone, { state: 'active' })).map((r) => r.id).sort()).toEqual(
    [first, last].sort(),
  );
  expect(
    (await selectSales(db, p, zone, { state: 'archive', origin: 'test' })).map((r) => r.paid),
  ).toEqual([50000, 50000]);
});
