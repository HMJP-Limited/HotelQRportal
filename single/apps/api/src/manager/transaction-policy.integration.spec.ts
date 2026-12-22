import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { configureTransactions, reloadActor, authorize } from './transaction-policy.js';
import { TransactionsController } from './transactions.controller.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { recordedChange } from '../finance/recorded-method.js';
import type { ManagerService } from './manager.service.js';
import type { AuthService } from '../auth/auth.service.js';

it('enforces scoped limits, independent approval, revocation and single capture on a POS-only property', async () => {
  const db = new PrismaClient(),
    propertyId = randomUUID(),
    outletId = randomUUID(),
    other = randomUUID(),
    number = 'ROOM-314';
  const controller = new TransactionsController(
    db,
    {} as ManagerService,
    { verifyStepUp: (token: string) => token === 'valid' } as AuthService,
  );
  const bills = new ManualPaymentsController(db);
  const user = async (role: string) => {
    const id = randomUUID();
    await db.user.create({
      data: {
        id,
        propertyId,
        email: id + '@example.invalid',
        name: role,
        status: 'active',
        roleAssignments: { create: { propertyId, outletId, role } },
      },
    });
    return reloadActor(db, id);
  };
  try {
    await db.property.create({
      data: { id: propertyId, name: 'Test privileges', checkoutMethods: ['manual_pos'] },
    });
    await db.outlet.createMany({
      data: [outletId, other].map((id) => ({
        id,
        propertyId,
        type: 'restaurant',
        nameI18n: { en: id },
      })),
    });
    const cashier = await user('cashier'),
      admin = await user('property_admin'),
      staff = await user('waiter');
    const a = await db.roleAssignment.findFirstOrThrow({ where: { userId: staff.id } });
    const rule = { enabled: true, review: true, limit: 1200000, exceptions: [] };
    const settings = {
      correction: rule,
      void: { ...rule, enabled: false },
      cancel: {
        ...rule,
        exceptions: [{ assignment: a.id, allow: true, limit: 1150000, review: true }],
      },
    };
    const write = (revision: number, allow = true) =>
      db.$transaction((tx) =>
        configureTransactions(tx, propertyId, admin.id, {
          revision,
          settings: {
            ...settings,
            cancel: {
              ...settings.cancel,
              exceptions: settings.cancel.exceptions.map((x) => ({ ...x, allow })),
            },
          },
        }),
      );
    await write(0);
    await expect(write(0)).rejects.toMatchObject({ status: 409 });
    const data = {
      propertyId,
      outletId,
      paymentMethod: 'manual_pos',
      subtotalMinor: 1150000,
      totalMinor: 1150000,
      taxMinor: 0,
      serviceChargeMinor: 0,
      status: 'placed',
    };
    const o = await db.order.create({ data: { ...data, number } });
    await expect(authorize(db, admin, o, 'void', 100)).rejects.toMatchObject({ status: 403 });
    await expect(authorize(db, staff, o, 'cancel', 1150001)).rejects.toMatchObject({ status: 403 });
    await expect(
      authorize(db, staff, { ...o, outletId: other }, 'cancel', 10),
    ).rejects.toMatchObject({ status: 403 });
    const cancel = {
      orderId: o.id,
      amountMinor: o.totalMinor,
      action: 'cancel' as const,
      revision: 1,
      reason: 'Incorrect room',
    };
    await controller.submit(cancel, randomUUID(), 'valid', staff);
    const pending = async () =>
      (
        await db.$queryRaw<
          { id: string }[]
        >`select id from transaction_reviews where "outletId"=${outletId} and status='pending'`
      )[0]!.id;
    const id = await pending();
    const decision = { approve: true, reason: 'Supervisor checked receipt' };
    await write(1, false);
    await expect(controller.review(id, decision, 'valid', admin)).rejects.toMatchObject({
      status: 403,
    });
    await controller.review(id, { ...decision, approve: false }, 'valid', admin);
    await write(2);
    await controller.submit(cancel, randomUUID(), 'valid', staff);
    await controller.review(await pending(), decision, 'valid', admin);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('cancelled');
    const paid = await db.order.create({ data: { ...data, number: 'TABLE-1' } });
    const { paymentId } = await bills.confirm(outletId, paid.id, cashier, {
      amountMinor: data.totalMinor,
      reference: 'POS-1234',
    });
    const preview = await bills.recorded(outletId, cashier, paid.number);
    const change = recordedChange.parse({
      paymentId,
      from: 'manual_pos',
      to: 'manual_transfer',
      reference: 'BANK-1234',
      reason: 'Credit confirmed',
      verified: true,
      revision: preview.revision,
    });
    expect(await bills.changeRecorded(outletId, cashier, paid.number, change)).toMatchObject({
      pending: true,
    });
    const rid = await pending();
    expect((await controller.options(outletId, admin)).reviews).toMatchObject([{ id: rid }]);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).method).toBe(
      'manual_pos',
    );
    await expect(controller.review(rid, decision, 'invalid', admin)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      controller.review(rid, decision, 'valid', { ...admin, id: cashier.id }),
    ).rejects.toMatchObject({ status: 403 });
    const results = await Promise.allSettled(
      [1, 2].map(() => controller.review(rid, decision, 'valid', admin)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.payment.findMany({ where: { orderId: paid.id } })).toMatchObject([
      { id: paymentId, method: 'manual_transfer', amountMinor: 1150000 },
    ]);
    expect(
      (await db.property.findUniqueOrThrow({ where: { id: propertyId } })).checkoutMethods,
    ).toEqual(['manual_pos']);
  } finally {
    await db.$executeRaw`delete from transaction_reviews where "outletId"=${outletId}`;
    await db.orderEvent.deleteMany({ where: { order: { propertyId } } });
    await db.payment.deleteMany({ where: { order: { propertyId } } });
    await db.order.deleteMany({ where: { propertyId } });
    await db.roleAssignment.deleteMany({ where: { propertyId } });
    await db.user.deleteMany({ where: { propertyId } });
    await db.outlet.deleteMany({ where: { propertyId } });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
