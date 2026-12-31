import { ShiftDutyController } from '../manager/shift-duty.controller.js';
import { ShiftBalancesController } from '../finance/shift-balances.controller.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { reloadActor } from '../manager/transaction-policy.js';
import type { AuthService } from '../auth/auth.service.js';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { shiftDigests, shiftHistory, configure, detail } from './shift-reports.js';
it('finalizes extended shifts an hour after the new end, respects staff visibility, verified addresses, preferences and retries', async () => {
  const db = new TenantPrismaClient();
  const propertyId = (await db.property.create({ data: { name: 'Shift report QA' } })).id;
  const now = new Date();
  const create = (role: string) =>
    db.user.create({
      data: {
        propertyId,
        email: randomUUID() + '@example.invalid',
        name: role,
        roleAssignments: { create: { role, propertyId } },
      },
    });
  try {
    const site = await db.outlet.create({
      data: { propertyId, nameI18n: { en: 'Outlet' }, type: 'restaurant' },
    });
    const admin = await create('property_admin'),
      accountant = await create('accountant'),
      user = await create('cashier'),
      manager = await create('manager'),
      other = await create('waiter'),
      director = await create('director'),
      testDirector = await create('director');
    await db.user.update({ where: { id: testDirector.id }, data: { isTestAccount: true } });
    const d = await db.staffShift.create({
      data: {
        propertyId,
        userId: user.id,
        origin: 'staff_login',
        role: 'cashier',
        createdBy: manager.id,
        startsAt: new Date(+now - 27 * 3600000),
        endsAt: new Date(+now - 30 * 60000),
      },
    });
    const sku = await db.menuItem.create({
      data: {
        propertyId,
        sku: randomUUID(),
        baseNameI18n: { en: 'Tea' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const listing = await db.outletMenuItem.create({
      data: { menuItemId: sku.id, outletId: site.id, priceMinor: 150000 },
    });
    const order = await db.order.create({
      data: {
        propertyId,
        outletId: site.id,
        number: randomUUID(),
        status: 'placed',
        currency: 'NGN',
        paymentMethod: 'manual_pos',
        placedAt: new Date(+now - 7200000),
        items: {
          create: {
            outletMenuItemId: listing.id,
            menuItemSnapshot: { name: 'Tea' },
            quantity: 1,
            unitPriceMinor: 150000,
            linePriceMinor: 150000,
          },
        },
        subtotalMinor: 150000,
        totalMinor: 150000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        events: {
          create: { toStatus: 'placed', revision: 1, actorType: 'staff', actorId: user.id },
        },
      },
    });
    const mail = { send: vi.fn().mockResolvedValue({}) };
    await shiftDigests(db, mail, now);
    expect(mail.send).not.toHaveBeenCalled();
    expect((await shiftHistory(db, propertyId, other.id, {})).count).toBe(0);
    expect((await shiftHistory(db, propertyId, director.id, {})).count).toBe(1);
    const list = await shiftHistory(db, propertyId, accountant.id, {});
    expect(list.count).toBe(1);
    expect(list.settings).toBeUndefined();
    expect((await shiftHistory(db, propertyId, accountant.id, { outlet: site.id })).count).toBe(0);
    await expect(detail(db, propertyId, user.id, d.id)).rejects.toThrow('one hour');
    expect(await detail(db, propertyId, accountant.id, d.id, false, true)).toMatchObject({
      live: true,
      firstRun: null,
      lastRun: null,
    });
    await expect(detail(db, propertyId, other.id, d.id, false, true)).rejects.toThrow();
    expect(
      (await shiftHistory(db, propertyId, accountant.id, {})).rows[0]?.firstRun,
    ).toBeUndefined();
    await expect(detail(db, propertyId, other.id, d.id)).rejects.toThrow();
    await db.reportEmailChannel.create({
      data: {
        propertyId,
        fromEmail: 'sender@example.invalid',
        enabled: true,
        testedAt: now,
        testedRevision: 1,
        revision: 1,
      },
    });
    for (const a of [user, manager, director, testDirector])
      await db.reportRecipient.create({
        data: {
          userId: a.id,
          propertyId,
          packs: [],
          createdBy: manager.id,
          verifiedEmail: a.email,
          emailEnabled: true,
          emailVerifiedAt: now,
        },
      });
    await configure(db, propertyId, admin.id, {
      revision: 0,
      recipients: [manager.id, director.id, testDirector.id],
      employee: true,
    });
    await db.$executeRaw`update shift_mail_policy set changed=now()-interval '2 hours' where property_id=${propertyId}`;
    await db.staffShift.update({ where: { id: d.id }, data: { endsAt: new Date(+now - 3700000) } });
    await shiftDigests(db, mail, now);
    await shiftDigests(db, mail, now);
    expect(mail.send.mock.calls.map((v) => v[1]).sort()).toEqual(
      [user.email, manager.email, director.email, testDirector.email].sort(),
    );
    expect((await detail(db, propertyId, user.id, d.id)).totals.outstanding).toBe(150000);
    expect((await detail(db, propertyId, user.id, d.id)).deliveries).toHaveLength(0);
    expect((await detail(db, propertyId, director.id, d.id)).operator).toBe(user.name);
    expect((await detail(db, propertyId, accountant.id, d.id)).operator).toBe(user.name);
    const sends = mail.send.mock.calls.length;
    const balances = new ShiftBalancesController(db, {
      verifyStepUp: () => false,
    } as unknown as AuthService);
    const employee = await reloadActor(db, user.id),
      accounts = await reloadActor(db, accountant.id);
    const controller = new ShiftDutyController(db, {} as AuthService);
    const closing = await controller.report(propertyId, accounts, '1', d.id);
    expect(closing.canVerify).toBe(true);
    const duty = await create('supervisor');
    const supervisor = await reloadActor(db, duty.id);
    expect((await shiftHistory(db, propertyId, duty.id, {})).count).toBe(0);
    await expect(controller.report(propertyId, supervisor, '1', d.id)).rejects.toMatchObject({
      status: 403,
    });
    await db.$executeRaw`insert into staff_page_grants(assignment_id,user_id,property_id,role,tasks) select id,"userId","propertyId",role,array['shifts.history'] from role_assignments where "userId"=${duty.id}`;
    expect((await shiftHistory(db, propertyId, duty.id, {})).count).toBeGreaterThan(0);
    expect(await controller.report(propertyId, supervisor, '1', d.id)).toMatchObject({
      canVerify: false,
      canPrint: false,
    });
    await db.$executeRaw`update staff_page_grants set tasks=array['shifts.history','shifts.print'] where user_id=${duty.id}`;
    expect(await controller.report(propertyId, supervisor, '1', d.id)).toMatchObject({
      canVerify: false,
      canPrint: true,
    });
    await expect(
      controller.verifyReport(propertyId, supervisor, d.id, {
        version: closing.version,
        confirmed: true,
      }),
    ).rejects.toThrow();
    await db.$executeRaw`delete from staff_page_grants where user_id=${duty.id}`;
    await expect(controller.report(propertyId, supervisor, '1', d.id)).rejects.toMatchObject({
      status: 403,
    });
    const ack = { version: closing.version, confirmed: true as const };
    await expect(controller.verifyReport(propertyId, employee, d.id, ack)).rejects.toThrow(
      'independent reviewer',
    );
    await controller.verifyReport(propertyId, accounts, d.id, ack);
    expect((await controller.report(propertyId, accounts, '1', d.id)).verified?.name).toBe(
      accountant.name,
    );
    const reference = randomUUID(),
      amountMinor = 150000;
    const entry = {
      order: order.id,
      requestId: randomUUID(),
      amount: amountMinor,
      revision: order.financialRevision,
      method: 'manual_pos',
      verified: true,
      reference,
    };
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('placed');
    const mine = await balances.list(employee, propertyId, { view: 'mine' });
    expect(mine.rows).toMatchObject([{ id: order.id, locked: true, due: amountMinor }]);
    expect((await balances.list(accounts, propertyId, { view: 'due' })).ranking[0]).toMatchObject({
      due: amountMinor,
      staff: user.id,
    });
    await expect(balances.list(employee, propertyId, { view: 'due' })).rejects.toThrow();
    await expect(
      new ManualPaymentsController(db).confirm(site.id, order.id, employee, {
        reference,
        amountMinor,
      }),
    ).rejects.toThrow(/ended shift/);
    await expect(balances.verify(employee, propertyId, entry)).rejects.toThrow();
    await expect(
      balances.verify(accounts, propertyId, { ...entry, amount: amountMinor - 1 }),
    ).rejects.toThrow();
    for (const invalid of ['MATCHED RECORD ON BOOK', '1234567890123456']) {
      await expect(
        balances.verify(accounts, propertyId, { ...entry, reference: invalid }),
      ).rejects.toThrow(/unique receipt/);
    }
    await balances.verify(accounts, propertyId, { ...entry, note: 'MATCHED RECORD ON BOOK' });
    expect(
      (
        await db.auditLog.findFirstOrThrow({
          where: { targetId: order.id, action: 'staff.ended_shift.payment_verified' },
        })
      ).after,
    ).toMatchObject({ reference: reference.toUpperCase(), note: 'MATCHED RECORD ON BOOK' });
    await expect(balances.verify(accounts, propertyId, entry)).rejects.toThrow();
    expect((await balances.list(employee, propertyId, { view: 'mine' })).rows).toEqual([]);
    await db.$executeRaw`update shift_report set issued=now()-interval '3 minutes' where shift_id=${d.id}`;
    await shiftDigests(db, mail, new Date());
    const refreshed = (await shiftHistory(db, propertyId, accountant.id, {})).rows[0]!;
    expect(refreshed.outstanding).toBe(0);
    expect(+refreshed.lastRun!).toBeGreaterThan(+refreshed.firstRun!);
    const settled = await detail(db, propertyId, accountant.id, d.id);
    expect((await controller.report(propertyId, accounts, '1', d.id)).verified).toBeNull();
    await expect(controller.verifyReport(propertyId, accounts, d.id, ack)).rejects.toThrow(
      'figures changed',
    );
    expect(settled.bills[0]?.status).toBe('completed');
    expect(settled.completion).toMatchObject({ completed: 1, remaining: 0 });
    await shiftDigests(db, mail, new Date());
    expect(await db.orderEvent.count({ where: { orderId: order.id, toStatus: 'completed' } })).toBe(
      1,
    );
    expect(await db.payment.count({ where: { orderId: order.id } })).toBe(1);
    expect(
      await db.auditLog.count({
        where: { targetId: order.id, action: 'shift.balanced.completed' },
      }),
    ).toBe(1);
    expect(settled.lastRun).toEqual(refreshed.lastRun);
    expect(settled.parties).toContainEqual(
      expect.objectContaining({ number: order.number, collectors: [accountant.name] }),
    );
    expect((await detail(db, propertyId, user.id, d.id)).parties).toEqual([]);
    expect(mail.send.mock.calls.length).toBe(sends);
    // Sales stay credited to the seller after a different employee verifies payment.
    for (const [status, paymentMethod, totalMinor] of [
      ['placed', 'manual_pos', 230000],
      ['cancelled', 'manual_pos', 900000],
      ['placed', 'owner_internal', 500000],
    ] as const) {
      await db.order.create({
        data: {
          propertyId,
          outletId: site.id,
          number: randomUUID(),
          status,
          currency: 'NGN',
          paymentMethod,
          placedAt: order.placedAt,
          subtotalMinor: totalMinor,
          totalMinor,
          taxMinor: 0,
          serviceChargeMinor: 0,
          events: {
            create: { toStatus: status, revision: 1, actorType: 'staff', actorId: other.id },
          },
        },
      });
    }
    const period = {
      view: 'sales',
      from: new Date(+now - 86400000).toISOString().slice(0, 10),
      to: new Date(+now + 86400000).toISOString().slice(0, 10),
    };
    await expect(balances.list(employee, propertyId, period)).rejects.toThrow();
    expect((await balances.list(accounts, propertyId, period)).ranking).toMatchObject([
      { staff: other.id, orders: 1, sales: 230000, due: 230000 },
      { staff: user.id, orders: 1, sales: 150000, due: 0 },
    ]);
    await db.roleAssignment.updateMany({
      where: { propertyId, userId: accountant.id },
      data: { scope: 'outlet', outletId: site.id },
    });
    expect((await shiftHistory(db, propertyId, accountant.id, {})).count).toBe(0);
    await expect(detail(db, propertyId, accountant.id, d.id)).rejects.toThrow();
  } finally {
    const where = { propertyId };
    await db.payment.deleteMany({ where: { order: { propertyId } } });
    await db.orderEvent.deleteMany({ where: { order: { propertyId } } });
    await db.orderItem.deleteMany({ where: { order: { propertyId } } });
    await db.order.deleteMany({ where });
    await db.outletMenuItem.deleteMany({ where: { outlet: { propertyId } } });
    await db.menuItem.deleteMany({ where });
    await db.staffShift.deleteMany({ where });
    await db.reportRecipient.deleteMany({ where });
    await db.reportEmailChannel.deleteMany({ where });
    await db.roleAssignment.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.outlet.deleteMany({ where });
    await db.property.delete({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
