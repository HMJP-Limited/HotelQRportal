import { compareOffers } from '../admin/reception-board.js';
import { ConfigService } from '@nestjs/config';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { FolioController } from '../pms/folio.controller.js';
import { timedRooms } from './availability.js';
import { pricingInput, pricingAction, pricingSnapshot } from '../admin/booking-pricing.js';
import { AdminLocationService } from '../admin/admin.services.js';
import { inventoryAction, inventoryInput, inventorySnapshot } from '../admin/booking-inventory.js';
import { managementBook, manage, invoices, accrue, monthEnds } from './management-accounts.js';
import { pricedRooms, quotes, quoteQuery } from './availability.js';
import { HoldExpiry } from './hold-expiry.js';
import { activation } from './activation.js';
import { inventoryPlan as reviewPlan } from './inventory-onboarding.js';
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { context, type Data, input, dayOffset } from './model.js';
import { read, command } from './controls.js';
import { lock, periodGuard } from './finance.js';

const db = new PrismaClient();
afterAll(() => db.$disconnect());
async function fixture() {
  const p = uuid();
  await db.property.create({ data: { id: p, name: 'Foundation QA', timeZone: 'Africa/Lagos' } });
  const outlet = (
    await db.outlet.create({
      data: { propertyId: p, nameI18n: { en: 'Terrace' }, type: 'restaurant' },
    })
  ).id;
  const room = (await db.room.create({ data: { propertyId: p, number: '21' } })).id;
  const department = (
    await db.staffDepartment.create({ data: { name: 'Operations', propertyId: p } })
  ).id;
  async function member(role: string, outletId?: string) {
    const assignment = uuid(),
      user = {
        assignment,
        id: uuid(),
        name: role,
        email: uuid() + '@example.invalid',
        familyId: uuid(),
        propertyId: p,
        roles: [{ propertyId: p, role, outletId }],
      };
    await db.user.create({
      data: {
        id: user.id,
        name: role,
        email: user.email,
        propertyId: p,
        roleAssignments: { create: { id: assignment, ...user.roles[0] } },
      },
    });
    return user;
  }
  const owner = await member('group_admin'),
    finance = await member('accountant'),
    admin = await member('property_admin'),
    desk = await member('front_desk'),
    worker = await member('runner'),
    scoped = await member('runner', outlet);
  type Actor = typeof owner;
  function get(who: Actor, day?: string) {
    return db.$transaction(async (tx) => read(await context(tx, p, who), day));
  }
  async function post(who: Actor, kind: string, fields: Data, id: string = uuid()) {
    await db.$transaction(async (tx) => {
      await lock(tx, p);
      return command(
        await context(tx, p, who),
        input.parse({ kind, fields, id, reason: 'QA reference' }),
      );
    });
    return id;
  }
  const today = (await get(owner)).today;
  return {
    p,
    outlet,
    room,
    department,
    owner,
    finance,
    admin,
    desk,
    worker,
    member,
    scoped,
    get,
    post,
    today,
  };
}

it('uses Lagos midnight for pending orders, exceptions and currency checks', async () => {
  const { p, outlet, owner, get } = await fixture();
  const place = (instant: string, currency: string) =>
    db.order.create({
      data: {
        propertyId: p,
        outletId: outlet,
        number: uuid(),
        placedAt: new Date(instant),
        subtotalMinor: 10000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 10000,
        paymentMethod: 'manual_pos',
        currency,
      },
    });
  const before = await place('2026-12-20T22:59:59.999Z', 'NGN');
  const midnight = await place('2026-12-20T23:00:00.000Z', 'USD');
  const after = await place('2026-12-21T00:15:00.000Z', 'NGN');
  const first = (await get(owner, '2026-12-20')).finance!;
  expect(first.days[6].outlets[0].pending).toBe(1);
  expect(first.exceptions.map((o) => o.number)).toEqual([before.number]);
  expect(first.checks.currency).toBe(0);

  const second = (await get(owner, '2026-12-21')).finance!;
  expect(second.days.slice(-2).map((d) => d.outlets[0].pending)).toEqual([1, 2]);
  expect(second.exceptions.map((o) => o.number).sort()).toEqual(
    [before.number, midnight.number, after.number].sort(),
  );
  expect(second.checks.currency).toBe(1);
});

it('enforces duty boundaries, reviewed employment records, routing, retention and revocation', async () => {
  const { owner, department, outlet, worker, scoped, admin, finance, post, get, today, p } =
    await fixture();
  await expect(get(scoped)).rejects.toMatchObject({ status: 403 });
  await expect(get({ ...owner, roles: [] })).rejects.toMatchObject({ status: 403 });
  await expect(
    post(finance, 'Duty', { assignment: worker.assignment, duty: 'HR', action: 'Grant' }),
  ).rejects.toMatchObject({ status: 403 });
  const grant = { assignment: worker.assignment, duty: 'HR', action: 'Grant' };
  const id = await post(owner, 'Duty', grant);
  await post(owner, 'Duty', grant, id);
  await expect(post(owner, 'Duty', { ...grant, action: 'Revoke' }, id)).rejects.toMatchObject({
    status: 409,
  });
  const centre = await post(admin, 'Centre', {
    code: 'HQ',
    name: 'Terrace',
    category: 'Profit',
    department,
    head: admin.id,
    budgetOwner: finance.id,
    location: outlet,
    start: today,
  });
  await post(owner, 'Approve', { ticket: centre });
  const terms = {
    employee: scoped.id,
    supervisor: admin.id,
    contract: 'Permanent',
    start: today,
    end: dayOffset(today, 60),
    grade: 'A1',
    reference: 'EMP1',
  };
  const ticket = await post(worker, 'Contract', terms);
  await expect(post(worker, 'Approve', { ticket })).rejects.toMatchObject({ status: 403 });
  await expect(post(finance, 'Approve', { ticket })).rejects.toMatchObject({ status: 403 });
  await post(owner, 'Approve', { ticket });
  const shift = await post(worker, 'Attendance', {
    employee: scoped.id,
    day: today,
    arrival: '22:00',
    departure: '04:00',
    reference: 'Clock 10',
  });
  await post(owner, 'Approve', { ticket: shift });
  expect((await get(worker)).controls.some((x) => x.data.workedMinutes === '360')).toBe(true);
  expect(JSON.stringify(await get(finance))).not.toContain('EMP1');
  await post(owner, 'Duty', { ...grant, action: 'Revoke' });
  await expect(get(worker)).rejects.toMatchObject({ status: 403 });
  await post(owner, 'Retention', { officer: owner.id, interval: '28', years: '7' });
  expect((await get(owner)).retention?.overdue).toBe(true);
  expect(await db.auditLog.count({ where: { propertyId: p } })).toBeGreaterThan(6);
});

it('serializes competing holds, checks staff assignment, applies deposits only after review and preserves reversals', async () => {
  const { p, owner, desk, admin, worker, finance, room, post, get, today } = await fixture();
  await post(owner, 'Duty', {
    assignment: worker.assignment,
    duty: 'Housekeeping',
    action: 'Grant',
  });
  await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
  await post(worker, 'Clean', { room, version: '1' });
  await post(admin, 'Inspect', { room, version: '2', outcome: 'Released' });
  await post(admin, 'RoomType', { room, type: 'DLX', capacity: '2' });
  await seedApproved(p, room);
  await post(admin, 'Rate', {
    code: 'FLEX',
    type: 'DLX',
    start: today,
    end: dayOffset(today, 30),
    nightly: '20000',
  });
  const h = {
    room,
    plan: 'FLEX',
    guests: '1',
    minutes: '15',
    start: today,
    end: dayOffset(today, 2),
  };
  const results = await Promise.allSettled(
    ['A', 'B'].map((reference) => post(desk, 'Hold', { ...h, reference })),
  );
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const booking = (await get(desk)).bookings[0].id;
  await post(desk, 'Confirm', { booking });
  await post(owner, 'Policy', {
    area: 'Reservations',
    reviewer: admin.id,
    substitute: owner.id,
    hours: '1',
    limit: '500',
  });
  for (const direction of ['Receipt', 'Refund']) {
    const ticket = await post(finance, 'Deposit', {
      booking,
      direction,
      account: 'Bank',
      reference: 'payment-' + direction,
      total: '1000',
    });
    await post(admin, 'Approve', { ticket });
    await expect(post(admin, 'Approve', { ticket })).rejects.toMatchObject({ status: 403 });
    await post(owner, 'Approve', { ticket });
    if (direction === 'Receipt')
      await expect(post(desk, 'Cancel', { booking })).rejects.toMatchObject({ status: 400 });
  }
  await post(desk, 'Cancel', { booking });
  await post(admin, 'RoomBlock', { room, condition: 'Maintenance', evidence: 'Plumbing' });
  await expect(post(desk, 'Hold', { ...h, reference: 'Next' })).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    post(admin, 'RoomBlock', { room, condition: 'Available', evidence: 'Plumbing' }),
  ).rejects.toMatchObject({ status: 400 });
  expect((await get(finance)).finance?.ledger).toHaveLength(2);
  expect((await get(worker)).bookings).toHaveLength(0);
});

it.each([false, true])(
  'requires signed days, reconciliation and account sign-off for monthly certification %s',
  async (monthly) => {
    const { p, outlet, department, owner, finance, admin, post, get, today } = await fixture();
    const product = await db.menuItem.create({
      data: {
        propertyId: p,
        sku: uuid(),
        baseNameI18n: { en: 'Drink' },
        baseDescI18n: { en: 'Drink' },
        costPriceMinor: 5000,
      },
    });
    const offer = await db.outletMenuItem.create({
      data: { outletId: outlet, menuItemId: product.id, priceMinor: 10000 },
    });
    const end = dayOffset(monthly ? today.slice(0, 7) + '-01' : today, -1);
    const centre = await post(admin, 'Centre', {
      code: 'HQ',
      name: 'Terrace',
      category: 'Profit',
      department,
      head: admin.id,
      budgetOwner: finance.id,
      location: outlet,
      start: dayOffset(end, -30),
    });
    await post(owner, 'Approve', { ticket: centre });
    await post(owner, 'Enforce', { start: dayOffset(end, -10) });
    const guard = () =>
      db.$transaction((tx) => periodGuard(tx, p, 'ClosePeriod', end, 'Africa/Lagos'));
    await expect(guard()).rejects.toMatchObject({ status: 400 });
    for (let i = monthly ? Number(end.slice(-2)) - 1 : 6; i >= 0; i--) {
      const day = dayOffset(end, -i),
        at = new Date(day + 'T10:00:00Z');
      await db.businessDay.create({
        data: {
          propertyId: p,
          outletId: outlet,
          businessDate: at,
          currency: 'NGN',
          status: 'closed',
          openingFloatMinor: 0,
          openedBy: owner.id,
          closedAt: at,
          closedBy: admin.id,
          expectedClosingCashMinor: 0,
          countedClosingCashMinor: 0,
          varianceMinor: 0,
        },
      });
      const order = await db.order.create({
        data: {
          propertyId: p,
          outletId: outlet,
          number: uuid(),
          placedAt: at,
          subtotalMinor: 10000,
          taxMinor: 0,
          serviceChargeMinor: 0,
          totalMinor: 10000,
          paymentMethod: 'manual_pos',
        },
      });
      await db.orderItem.create({
        data: {
          orderId: order.id,
          outletMenuItemId: offer.id,
          quantity: 1,
          menuItemSnapshot: { name: 'Drink' },
          unitPriceMinor: 10000,
          linePriceMinor: 10000,
        },
      });
      const pay = await db.payment.create({
        data: {
          orderId: order.id,
          method: 'manual_pos',
          provider: 'manual',
          idempotencyKey: uuid(),
          amountMinor: 10000,
          status: 'captured',
          capturedAt: at,
        },
      });
      expect((await get(owner, day)).finance?.days[6].clear).toBe(false);
      await db.order.update({ where: { id: order.id }, data: { status: 'completed' } });
      await db.settlementLine.create({
        data: {
          outletId: outlet,
          provider: 'manual',
          paymentId: pay.id,
          reference: uuid(),
          currency: 'NGN',
          amountMinor: 10000,
          batch: uuid(),
          recordedBy: finance.id,
        },
      });
      const ticket = await post(finance, 'Daily', {
        day,
        counts: JSON.stringify([{ outlet, cash: '0', terminal: '100', transfer: '0', other: '0' }]),
        evidence: 'Statement 1',
      });
      await post(owner, 'Approve', { ticket });
    }
    const report = (await get(owner, end)).finance!;
    expect(report.days.every((d) => d.signed)).toBe(true);
    for (const a of report.statement) {
      const ticket = await post(finance, 'Mapping', {
        ledger: a.account,
        code: 'A' + report.statement.indexOf(a),
        centre: 'HQ',
      });
      await post(owner, 'Approve', { ticket });
      const balance = await post(finance, 'Balance', {
        day: end,
        ledger: a.account,
        actual: String(+a.balance / 100),
        reference: 'Independent trial balance',
      });
      await post(owner, 'Approve', { ticket: balance });
    }
    const ticket = await post(finance, 'Close', { day: end, evidence: 'Test pack' });
    await post(owner, 'Approve', { ticket });
    await guard();
    await expect(guard()).rejects.toMatchObject({ status: 400 });
    if (monthly) {
      const period = uuid(),
        day = end;
      await expect(
        post(finance, 'CertifyMonth', { day, evidence: 'QA month statement' }),
      ).rejects.toThrow(/Close this month/);
      await db.$executeRaw`insert into store_documents(id,property_id,kind,state,author,data)values(${period},${p},'ClosePeriod','Closed',${owner.id},'{}')`;
      await db.$executeRaw`insert into store_closed24(document,property_id,location,created,event,reference,debit,credit,amount)select ${period},property_id,location,created,event,reference,debit,credit,amount from store_effective24 where property_id=${p}`;
      await db.$executeRaw`insert into store_periods22 values(${p},${day}::date,${period},'[]',null,now())`;
      const request = await post(finance, 'CertifyMonth', { day, evidence: 'QA month statement' });
      await expect(post(finance, 'Approve', { ticket: request })).rejects.toMatchObject({
        status: 403,
      });
      await post(owner, 'Approve', { ticket: request });
      await expect(
        post(finance, 'CertifyMonth', { day, evidence: 'QA month statement' }),
      ).rejects.toThrow(/already certified/);
      return;
    }
    const row = report.ledger.find((x) => x.credit === 'Sales')!;
    const correction = await post(finance, 'Correction', {
      event: row.event,
      total: '50',
      reference: 'CR1',
    });
    await post(owner, 'Approve', { ticket: correction });
    expect((await get(admin)).finance!.ledger[0].debit).toBe('Sales');
    await db.settlementLine.deleteMany({ where: { outletId: outlet } });
    expect((await get(owner, end)).finance!.ready).toBe(false);
  },
);

it('binds an optional expense release to this expense revision, reviewer and decision', async () => {
  const { p, owner, finance, admin, post, today } = await fixture();
  const { FinanceService } = await import('../finance/finance.service.js');
  const { AuditService } = await import('../audit/audit.service.js');
  const service = new FinanceService(db, new AuditService(db));
  const category = await db.expenseCategory.create({
    data: { propertyId: p, name: 'Linen', code: 'L' },
  });
  const expense = await db.expense.create({
    data: {
      propertyId: p,
      categoryId: category.id,
      incurredOn: new Date(today),
      amountMinor: 120000,
      paymentMethod: 'bank',
      remarks: 'Sheets',
      status: 'submitted',
      createdBy: finance.id,
      submittedBy: finance.id,
    },
  });
  await post(owner, 'Policy', {
    area: 'Expenses',
    reviewer: admin.id,
    substitute: owner.id,
    hours: '2',
    limit: '1000',
  });
  const approve = () =>
    service.decideExpense(
      expense.id,
      { decision: 'approve', reason: 'Verified sheets order' },
      owner,
    );
  await expect(approve()).rejects.toThrow('independent expense release');
  const ticket = await post(finance, 'Expense', {
    operation: 'Approve',
    expense: expense.id,
    total: '1200',
    reference: 'verified vendor',
  });
  await post(admin, 'Approve', { ticket });
  await expect(approve()).rejects.toThrow('independent expense release');
  await post(owner, 'Approve', { ticket });
  expect((await approve()).status).toBe('approved');
  await expect(
    service.decideExpense(expense.id, { decision: 'void', reason: 'Mistaken receipt' }, admin),
  ).rejects.toThrow('independent expense release');
});
it('checks recovered period evidence, flags a late change and retains the frozen balance', async () => {
  const { p, owner, worker, finance, today, get, post, outlet } = await fixture();
  await post(owner, 'Duty', { assignment: worker.assignment, duty: 'Auditor', action: 'Grant' });
  const period = uuid(),
    day = dayOffset(today, -1);
  await db.$executeRaw`insert into store_documents(id,property_id,kind,state,author,data)values(${period},${p},'ClosePeriod','Closed',${owner.id},'{}')`;
  const order = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      number: uuid(),
      placedAt: new Date(day),
      subtotalMinor: 20000,
      taxMinor: 0,
      serviceChargeMinor: 0,
      totalMinor: 20000,
      paymentMethod: 'manual_pos',
      status: 'completed',
    },
  });
  await db.$executeRaw`insert into store_closed24(document,property_id,location,created,event,reference,debit,credit,amount)select ${period},property_id,location,created,event,reference,debit,credit,amount from store_effective24 where property_id=${p}`;
  await db.$executeRaw`insert into store_periods22 values(${p},${day}::date,${period},'[]',null,now())`;
  const original = await get(worker, day);
  expect(original.finance!.drift).toHaveLength(0);
  expect(original.forms.Correction).toBeUndefined();
  await db.order.update({ where: { id: order.id }, data: { totalMinor: 30000 } });
  const after = await get(finance, day);
  expect(after.finance!.drift).toHaveLength(1);
  expect(after.finance!.statement).toEqual(original.finance!.statement);
  const ticket = await post(worker, 'Recovery', {
    period,
    digest: original.periods[0].fingerprint,
    evidence: 'Independently restored test database',
  });
  await post(owner, 'Approve', { ticket });
  await expect(db.$executeRaw`delete from hotel_evidence where property_id=${p}`).rejects.toThrow(
    'append-only',
  );
});
it('keeps HR data and pay separate and rejects leave overlap, non-members and invalid approval', async () => {
  const { p, worker, admin, owner, scoped, post, get, today } = await fixture();
  const another = await fixture();
  await post(owner, 'Duty', { assignment: worker.assignment, duty: 'HR', action: 'Grant' });
  await post(owner, 'Duty', { assignment: admin.assignment, duty: 'Payroll', action: 'Grant' });
  const terms = {
    employee: scoped.id,
    supervisor: admin.id,
    contract: 'Permanent',
    start: today,
    end: dayOffset(today, 365),
    grade: 'G1',
    reference: 'HR-12',
  };
  await expect(
    post(worker, 'Contract', { ...terms, supervisor: another.worker.id }),
  ).rejects.toThrow('active employee');
  await post(owner, 'Approve', { ticket: await post(worker, 'Contract', terms) });
  const leave = { employee: scoped.id, leave: 'Annual', start: today, end: dayOffset(today, 1) };
  await post(owner, 'Approve', { ticket: await post(worker, 'Leave', leave) });
  const duplicate = await post(worker, 'Leave', leave);
  await expect(post(owner, 'Approve', { ticket: duplicate })).rejects.toThrow('Dates already');
  await post(worker, 'Withdraw', { ticket: duplicate });
  const pay = await post(admin, 'Pay', {
    employee: scoped.id,
    start: today,
    end: dayOffset(today, 29),
    salary: '180000',
    allowance: '10000',
    deduction: '5000',
    reference: 'PAY-17',
  });
  await post(owner, 'Approve', { ticket: pay });
  expect(JSON.stringify(await get(worker))).not.toContain('PAY-17');
  expect((await get(admin)).controls.find((t) => t.id === pay)?.data.net).toBe('185000.00');
  expect(await db.auditLog.count({ where: { propertyId: p } })).toBeGreaterThan(6);
});

it('refuses stale approval when the submitting assignment loses its duty', async () => {
  const { owner, worker, scoped, post, today } = await fixture();
  const grant = { assignment: worker.assignment, duty: 'HR', action: 'Grant' };
  await post(owner, 'Duty', grant);
  const ticket = await post(worker, 'Contract', {
    employee: scoped.id,
    supervisor: owner.id,
    grade: 'G2',
    contract: 'Permanent',
    start: today,
    end: dayOffset(today, 20),
    reference: 'QA-101',
  });
  await post(owner, 'Duty', { ...grant, action: 'Revoke' });
  await expect(post(owner, 'Approve', { ticket })).rejects.toThrow('no longer has access');
  await post(owner, 'Reject', { ticket });
});

it('reconciles two independent registers against seven signed days without changing operational records', async () => {
  const { rollout } = await import('./rollout.js');
  const { p, owner, admin, finance, outlet, worker, post, get, today, department, member } =
    await fixture();
  const keeper = await member('stock_keeper'),
    manager = await member('manager');
  const end = dayOffset(today, -1),
    start = dayOffset(end, -6);
  const readRun = async (who: typeof owner, day = end) =>
    db.$transaction(async (tx) => {
      const report = await rollout(tx, p, who, day);
      if (!('version' in report)) throw Error('Missing report');
      return report;
    });
  const device = await db.staffDevice.create({
    data: {
      propertyId: p,
      digest: uuid(),
      platform: 'windows',
      status: 'approved',
      lastUser: owner.id,
    },
  });
  await db.$executeRaw`insert into pos_updates ("deviceId",version,target,status,"seenAt") values(${device.id},'1.0.0-rc.48.95','1.0.0-rc.48.95','installed',now())`;
  const pilot = await readRun(owner);
  expect(pilot.devices?.[0]?.action).toBe('Confirmed');
  const rehearsal = {
    device: device.id,
    build: '1.0.0-rc.48.95',
    printer: 'Pass',
    interrupted: 'Pass',
    replay: 'Pass',
    sync: 'Pass',
    rollback: 'Pass',
    evidence: 'Rehearsal log',
  };
  await post(owner, 'Pilot', rehearsal);
  await expect(post(keeper, 'Pilot', rehearsal)).rejects.toMatchObject({ status: 403 });
  expect(pilot.deployment?.[0]).toMatchObject({ tracked: 1, assigned: 1, verified: 1, stale: 0 });
  expect((await readRun(keeper)).deployment).toBeUndefined();
  await db.$executeRaw`update pos_updates set "seenAt"=now()-interval '2 days' where "deviceId"=${device.id}`;
  const stale = await readRun(owner);
  expect(stale.devices?.[0].action).toContain('Reconnect');
  await expect(post(owner, 'Pilot', rehearsal)).rejects.toMatchObject({ status: 400 });
  expect(stale.deployment?.[0]).toMatchObject({ verified: 0, stale: 1 });
  expect(stale.version).toBe(pilot.version);
  const submit = async (
    who: typeof owner,
    action: import('./rollout.js').RolloutInput['action'],
    day = end,
    override?: string,
    version?: string,
  ) => {
    const report = await readRun(who, day);
    const rows =
      action === 'accounts'
        ? report.accounts
        : action === 'stock'
          ? report.stock
          : action === 'certify'
            ? [
                { id: 'opening', values: ['100'] },
                { id: 'stock', values: ['100'] },
              ]
            : [];
    return db.$transaction(async (tx) => {
      await lock(tx, p);
      return rollout(tx, p, who, day, {
        action,
        confirmation: action === 'activate' && !override ? 'ACTIVATE' : undefined,
        reference: 'QA signed sheet 1',
        through: day,
        version: version ?? report.version,
        values: rows.map((r) => ({
          id: r.id,
          amounts: override !== undefined ? [override] : r.values,
        })),
      });
    });
  };
  await expect(readRun(worker)).rejects.toMatchObject({ status: 403 });
  await expect(submit(finance, 'start')).rejects.toMatchObject({ status: 403 });
  await submit(manager, 'start');
  await expect(submit(manager, 'start')).rejects.toMatchObject({ status: 400 });
  expect((await readRun(keeper)).accounts).toEqual([]);
  expect((await readRun(owner)).ready).toBe(false);
  // Simulate the passage of seven days in this isolated property.
  await db.$executeRaw`update hotel_controls set data=data || jsonb_build_object('day',${start}::text) where property_id=${p} and kind='Rollout' and code='start'`;
  const item = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'SKU-1',
      stockTracked: true,
      baseNameI18n: { en: 'Water' },
      baseDescI18n: { en: 'Water' },
      costPriceMinor: 1000,
      allergenTags: [],
      dietaryTags: [],
    },
  });
  const balance = await db.stockBalance.create({
    data: { propertyId: p, menuItemId: item.id, locationKey: outlet, onHand: 10 },
  });
  const vendor = await db.supplier.create({ data: { propertyId: p, name: 'QA Supplier' } });
  await db.$executeRaw`insert into store_rules values(${p},${item.id},${outlet},1,20,1,'Retail',1,${vendor.id})`;
  const { activation } = await import('./activation.js');
  const { inventoryPlan } = await import('./inventory-onboarding.js');
  await db.$executeRaw`update store_rules set minimum=12 where property_id=${p} and location=${outlet}`;
  const plan = await db.$transaction(async (tx) => activation(tx, p, await inventoryPlan(tx, p)));
  expect(plan.low).toMatchObject([{ units: 10, vendor: vendor.id, site: outlet }]);
  await db.$executeRaw`update store_rules set minimum=1 where property_id=${p} and location=${outlet}`;
  await db.$executeRaw`insert into store_postings(property_id,location,event,reference,created,debit,credit,amount) values(${p},${outlet},'opening28/1','Opening sheet',${start}::date,'Inventory','Opening balances',10000)`;
  const centre = await post(admin, 'Centre', {
    code: 'HQ',
    name: 'Terrace',
    category: 'Profit',
    department,
    head: admin.id,
    budgetOwner: finance.id,
    location: outlet,
    start: dayOffset(end, -30),
  });
  await post(owner, 'Approve', { ticket: centre });
  for (let i = 0; i < 7; i++) {
    const day = dayOffset(start, i),
      at = new Date(day + 'T10:00:00Z');
    await db.businessDay.create({
      data: {
        propertyId: p,
        outletId: outlet,
        businessDate: at,
        currency: 'NGN',
        status: 'closed',
        openingFloatMinor: 0,
        openedBy: owner.id,
        closedAt: at,
        closedBy: admin.id,
        expectedClosingCashMinor: 0,
        countedClosingCashMinor: 0,
        varianceMinor: 0,
      },
    });
    const ticket = await post(finance, 'Daily', {
      day,
      counts: JSON.stringify([{ outlet, cash: '0', terminal: '0', transfer: '0', other: '0' }]),
      evidence: 'Statement 1',
    });
    await post(owner, 'Approve', { ticket });
    const doc = uuid();
    await db.$executeRaw`insert into store_documents(id,property_id,kind,state,source,author,data) values(${doc},${p},'Certificate','Closed',${outlet},${keeper.id},${JSON.stringify({ stage28: i ? 'Closing' : 'Opening' })}::jsonb)`;
    await db.$executeRaw`insert into store_runs28(document,property_id,location,snapshot) values(${doc},${p},${outlet},${JSON.stringify({ day, snapshot: [{ sku: item.sku, qty: 10, revision: 0, reserved: 0 }] })}::jsonb)`;
    await submit(finance, 'accounts', day);
    if (i === 0) {
      await expect(submit(keeper, 'stock', day, '')).rejects.toMatchObject({ status: 400 });
      const old = (await readRun(keeper, day)).version;
      await submit(keeper, 'stock', day, '9');
      expect((await readRun(owner, day)).days.at(-1)?.stockOK).toBe(false);
      await expect(submit(keeper, 'stock', day, '10', old)).rejects.toMatchObject({ status: 409 });
    }
    await submit(keeper, 'stock', day);
  }
  const report = (await get(owner, end)).finance!;
  for (const a of report.statement) {
    const ticket = await post(finance, 'Mapping', {
      ledger: a.account,
      code: 'A' + report.statement.indexOf(a),
      centre: 'HQ',
    });
    await post(owner, 'Approve', { ticket });
    const review = await post(finance, 'Balance', {
      day: end,
      ledger: a.account,
      actual: String(+a.balance / 100),
      reference: 'Independent trial balance',
    });
    await post(owner, 'Approve', { ticket: review });
  }
  const draft = await readRun(owner);
  expect(draft.ready).toBe(false);
  expect(draft.certification?.proof).toMatchObject({
    from: start,
    through: end,
    status: 'Draft',
    blockers: [],
  });
  expect((await readRun(keeper)).certification).toBeNull();
  await expect(submit(finance, 'certify')).rejects.toMatchObject({ status: 403 });
  const { financialReview } = await import('./statements.js');
  const sign = async (actor: typeof owner, action: 'approve' | 'submit', from = start) =>
    db.$transaction(async (tx) => {
      const r = await financialReview(tx, p, actor, from, end);
      await financialReview(tx, p, actor, from, end, {
        action,
        from,
        through: end,
        note: 'QA approved statement evidence',
        version: r.version,
      });
    });
  await sign(finance, 'submit');
  expect((await readRun(owner)).ready).toBe(false);
  const reviewer = await member('manager');
  await sign(reviewer, 'approve');
  await expect(submit(finance, 'certify', end, undefined, draft.version)).rejects.toMatchObject({
    status: 409,
  });
  const checked = await readRun(owner);
  expect(checked.gates.filter((g) => !g[1])).toEqual([]);
  expect(checked.ready).toBe(true);
  await expect(submit(keeper, 'certify')).rejects.toMatchObject({ status: 403 });
  await expect(submit(admin, 'certify', end, '0')).rejects.toMatchObject({ status: 400 });
  await submit(admin, 'certify');
  await expect(submit(admin, 'approve')).rejects.toMatchObject({ status: 403 });
  await submit(manager, 'return');
  await expect(submit(manager, 'approve')).rejects.toMatchObject({ status: 403 });
  await submit(finance, 'certify');
  await submit(manager, 'approve');
  await submit(keeper, 'stock', end, '9');
  await expect(submit(owner, 'activate')).rejects.toMatchObject({ status: 403 });
  await submit(keeper, 'stock');
  await submit(finance, 'certify');
  await submit(manager, 'approve');
  await expect(submit(manager, 'activate')).rejects.toMatchObject({ status: 403 });
  await expect(submit(owner, 'activate', end, 'missing')).rejects.toMatchObject({ status: 400 });
  const firstId = (await readRun(owner)).certification?.certificateId;
  expect(firstId).toBeTruthy();
  await db.roleAssignment.delete({ where: { id: reviewer.assignment } });
  expect((await readRun(owner)).certification?.proof.status).toBe('Changed');
  await expect(submit(owner, 'activate')).rejects.toMatchObject({ status: 403 });
  await sign(finance, 'submit');
  await sign(manager, 'approve');
  await expect(submit(owner, 'activate')).rejects.toMatchObject({ status: 403 });
  await submit(finance, 'certify');
  await submit(manager, 'approve');
  await submit(owner, 'activate');
  const activated = await readRun(owner);
  expect(activated.active).toBe(true);
  expect(activated.certification?.certificateId).not.toBe(firstId);
  expect(activated.certification?.proof.signers).toHaveLength(2);
  expect((await readRun(owner, start)).certification?.proof).toEqual(
    activated.certification?.proof,
  );
  await expect(submit(owner, 'activate')).rejects.toMatchObject({ status: 400 });
  expect(await db.auditLog.count({ where: { propertyId: p, action: 'rollout.activate' } })).toBe(1);
  await expect(
    db.$transaction((tx) => periodGuard(tx, p, 'ClosePeriod', today, 'Africa/Lagos')),
  ).rejects.toMatchObject({ status: 400 });
  expect(await db.stockMovement.count({ where: { propertyId: p } })).toBe(0);
  expect(await db.order.count({ where: { propertyId: p } })).toBe(0);
  await db.stockBalance.update({ where: { id: balance.id }, data: { revision: { increment: 1 } } });
  expect((await readRun(owner)).ready).toBe(false);
});
it('holds reconciliation for a chargeback until separately reviewed, without posting a receipt', async () => {
  const { p, admin, finance, worker, today, outlet, post } = await fixture();
  const { closeBlocks } = await import('./close-blocks.js');
  const read = () => closeBlocks(db, p, 'UTC', today, today);
  const evidence = 'Bank advice 1234',
    reference = 'DEP-1';
  const fields = {
    day: today,
    location: outlet,
    problem: 'Chargeback',
    reference,
    total: '100',
    evidence,
  };
  await expect(post(worker, 'BankIssue', fields)).rejects.toMatchObject({ status: 403 });
  await post(finance, 'BankIssue', fields);
  expect(await read()).toHaveLength(1);
  const ticket = await post(finance, 'ClearBank', { reference, evidence });
  await expect(post(finance, 'Approve', { ticket })).rejects.toMatchObject({ status: 403 });
  await post(admin, 'Approve', { ticket });
  expect(await read()).toHaveLength(0);
});
it('reconciles exact cash, prior earnings and statement sign-off with independent review and invalidation', async () => {
  const { financialReview } = await import('./statements.js');
  const { p, finance, admin, worker, member, today, outlet } = await fixture();
  const manager = await member('manager');
  const get = (a: typeof finance, cmd?: Parameters<typeof financialReview>[5]) =>
    db.$transaction((tx) => financialReview(tx, p, a, today, today, cmd));
  const post = (a: typeof finance, action: 'submit' | 'approve' | 'return', version: string) =>
    get(a, {
      action,
      from: today,
      through: today,
      version,
      note: 'Reviewed with daily registers',
    });
  await expect(get(worker)).rejects.toThrow();
  await expect(get(await member('accountant', outlet))).rejects.toThrow();
  await expect(get({ ...finance, lockedStation: true })).rejects.toThrow();
  await expect(
    db.$transaction((tx) => financialReview(tx, p, finance, '2000-01-01', today)),
  ).rejects.toThrow();
  const defaultPeriod = await db.$transaction((tx) =>
    financialReview(tx, p, finance, undefined, '2024-02-29'),
  );
  expect(defaultPeriod).toMatchObject({ from: '2024-02-01', through: '2024-02-29' });
  const repeatedDate = [today, today] as unknown as string;
  for (const [start, end] of [
    [repeatedDate, today],
    [undefined, repeatedDate],
  ]) {
    await expect(
      db.$transaction((tx) => financialReview(tx, p, finance, start, end)),
    ).rejects.toMatchObject({ status: 400 });
  }
  const add = async (event: string, debit: string, credit: string, value: number, dt = today) => {
    await db.$executeRaw`insert into store_postings(property_id,location,event,reference,created,debit,credit,amount) values(${p},${outlet},${event},'test',${dt}::date::timestamp at time zone 'Africa/Lagos',${debit},${credit},${value})`;
  };
  await add('opening28/1', 'Bank', 'Opening balances', 10000, dayOffset(today, -1));
  await add('other/1', 'Bank', 'Sales', 5000, dayOffset(today, -1));
  await add('other/2', 'Cash', 'Sales', 17500);
  await add('other/3', 'Bank', 'Cash', 5000);
  await add('other/4', 'Operating expenses', 'Bank', 1000);
  const r = await get(finance);
  expect(r.book).toMatchObject({
    debit: '235.00',
    credit: '235.00',
    income: '175.00',
    expense: '10.00',
    previous: '50.00',
    result: '165.00',
    openingCash: '150.00',
    closingCash: '315.00',
    flow: '165.00',
    netEquity: '315.00',
    variance: '0.00',
    balanced: true,
  });
  expect(r.blockers).toEqual([]);
  await expect(post(manager, 'submit', r.version)).rejects.toThrow();
  await post(admin, 'submit', r.version);
  const s = await get(manager);
  await expect(post(admin, 'approve', s.version)).rejects.toThrow();
  await expect(post(manager, 'approve', r.version)).rejects.toThrow();
  await post(manager, 'return', s.version);
  const back = await get(finance);
  expect(back.status).toBe('Returned');
  await post(finance, 'submit', back.version);
  await post(manager, 'approve', (await get(manager)).version);
  expect((await get(finance)).status).toBe('Approved');
  await add('other/5', 'Operating expenses', 'Cash', 100);
  const changed = await get(finance);
  expect(changed.status).toBe('Changed');
  expect(changed.history).toHaveLength(4);
  expect(
    await db.auditLog.count({
      where: { propertyId: p, targetType: 'statement' },
    }),
  ).toBe(4);
  await add('other/6', 'Cash', 'Unknown', 100);
  await post(finance, 'submit', (await get(finance)).version);
  await expect(post(manager, 'approve', (await get(manager)).version)).rejects.toThrow(
    /outstanding controls/,
  );
});
it('merges one verified tender across scoped checks with atomic rollback, replay and one receipt', async () => {
  const { ManualPaymentsController } = await import('../finance/manual-payments.controller.js');
  const { TillController } = await import('../finance/till.controller.js');
  const { p, member, outlet, today } = await fixture();
  const actor = await member('cashier'),
    scoped = await member('cashier', outlet);
  const other = (
    await db.outlet.create({
      data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'bar' },
    })
  ).id;
  const make = async (site: string, total: number, method = 'manual_pos') =>
    db.order.create({
      data: {
        number: uuid().toUpperCase(),
        propertyId: p,
        outletId: site,
        paymentMethod: method,
        trackCashCollection: true,
        totalMinor: total,
        subtotalMinor: total,
        taxMinor: 0,
        serviceChargeMinor: 0,
      },
    });
  const one = await make(outlet, 10000),
    two = await make(other, 25000);
  const pay = new ManualPaymentsController(db);
  const lines = [one, two].map((o) => ({
    orderId: o.id,
    revision: 1,
    expectedMethod: 'manual_pos' as const,
    amountMinor: o.totalMinor,
  }));
  const input = {
    batchId: uuid(),
    currency: 'NGN',
    verified: true as const,
    totalMinor: 35000,
    lines,
    singlePayer: 'BANK-PAID-123',
  };
  await expect(pay.bulkConfirm(outlet, scoped, input)).rejects.toThrow();
  await expect(
    pay.bulkConfirm(outlet, actor, {
      ...input,
      lines: [lines[0], { ...lines[1], expectedMethod: 'manual_transfer' }],
    }),
  ).rejects.toThrow();
  await expect(
    pay.bulkConfirm(outlet, actor, {
      ...input,
      lines: lines.map((v, i) => ({ ...v, revision: i + 1 })),
    }),
  ).rejects.toThrow();
  expect(await db.payment.count({ where: { orderId: { in: [one.id, two.id] } } })).toBe(0);
  const first = await Promise.all([
    pay.bulkConfirm(outlet, actor, input),
    pay.bulkConfirm(outlet, actor, input),
  ]);
  expect(first.map((r) => r.repeated).sort()).toEqual([false, true]);
  const receipt = await pay.receipt(outlet, actor, one.number);
  expect(receipt.totalMinor).toBe(35000);
  expect(receipt.lines).toHaveLength(2);
  await expect(pay.receipt(outlet, scoped, one.number)).rejects.toThrow();
  await expect(
    pay.bulkConfirm(outlet, actor, { ...input, singlePayer: 'OTHER' }),
  ).rejects.toThrow();
  const third = await make(outlet, 10000),
    fourth = await make(outlet, 25000);
  await expect(
    pay.bulkConfirm(outlet, actor, {
      ...input,
      batchId: uuid(),
      lines: lines.map((l, i) => ({
        ...l,
        orderId: i ? third.id : fourth.id,
        amountMinor: i ? 10000 : 25000,
      })),
    }),
  ).rejects.toThrow();
  const payments = await db.payment.findMany({
    where: { order: { propertyId: p } },
  });
  expect(payments).toHaveLength(2);
  expect(payments.reduce((s, a) => s + a.amountMinor, 0)).toBe(35000);
  expect(payments.every((a) => a.providerTransactionId === input.singlePayer)).toBe(true);
  const { storeWrite } = await import('../catalog/stores.js');
  const { financialReview } = await import('./statements.js');
  const lead = await member('property_admin'),
    approver = await member('property_admin');
  const readGroup = () => db.$transaction((tx) => financialReview(tx, p, lead, today, today));
  expect((await readGroup()).merged[0]).toMatchObject({ available: true, count: 2, total: 35000 });
  const values = {
    source: outlet,
    allocation: 'MERGED/' + input.batchId,
    fees: '5.00',
    net: '345.00',
    credit: 'BANK-001',
    note: 'Bank credit',
  };
  const matchBank = (v: typeof values) =>
    storeWrite(db, p, lead, true, { action: 'BankBatch', values: v, request: uuid() });
  await expect(matchBank({ ...values, net: '346.00' })).rejects.toThrow();
  const settlement = await matchBank(values);
  await storeWrite(db, p, approver, true, {
    action: 'Approve',
    id: settlement.id,
    revision: 1,
    values: {},
    request: uuid(),
  });
  const after = await readGroup();
  expect(after.merged[0].available).toBe(false);
  expect(after.bank.unmatched).toBe(0);
  expect(after.book.closingCash).toBe('345.00');
  expect(after.book.trial.find((a) => a.account === 'Settlement clearing').closing).toBe('0.00');
  await expect(matchBank({ ...values, credit: 'BANK-002' })).rejects.toThrow();
  const { AssistedOrderController } = await import('../order/assisted.controller.js');
  const printer = new AssistedOrderController(
    db,
    undefined!,
    undefined!,
    undefined!,
    undefined!,
    undefined!,
    undefined!,
  );
  const printed = {
    kind: 'receipt' as const,
    reference: input.batchId,
    submitted: true,
    reprint: false,
  };
  await expect(printer.printResult(scoped, outlet, printed)).rejects.toThrow();
  await printer.printResult(actor, outlet, printed);
  expect(
    await db.auditLog.count({ where: { targetType: 'merged_receipt', targetId: input.batchId } }),
  ).toBe(1);
  const bankOrders = [
    await make(outlet, 10000, 'manual_transfer'),
    await make(outlet, 25000, 'manual_transfer'),
  ];
  const bankPayment = {
    ...input,
    batchId: uuid(),
    singlePayer: 'TRF-002',
    lines: bankOrders.map((o) => ({
      orderId: o.id,
      revision: 1,
      amountMinor: o.totalMinor,
      expectedMethod: 'manual_transfer' as const,
    })),
  };
  const transfer = await pay.bulkConfirm(outlet, actor, bankPayment);
  expect(transfer.receipt.method).toBe('manual_transfer');
  expect(transfer.receipt.totalMinor).toBe(35000);
  const till = new TillController(db);
  const day = await db.businessDay.create({
    data: {
      propertyId: p,
      outletId: outlet,
      businessDate: new Date(today),
      currency: 'NGN',
      status: 'open',
      openingFloatMinor: 0,
      openedBy: actor.id,
      collectionMode: 'explicit',
    },
  });
  const shift = await db.tillShift.create({
    data: {
      businessDayId: day.id,
      cashierId: actor.id,
      openingMinor: 0,
      registerName: 'cash',
    },
  });
  const cash = [
    await make(outlet, 10000, 'cash_on_delivery'),
    await make(outlet, 25000, 'cash_on_delivery'),
  ];
  const request = {
    ...input,
    singlePayer: true as const,
    batchId: uuid(),
    shiftId: shift.id,
    lines: cash.map((o) => ({
      orderId: o.id,
      requestId: uuid(),
      revision: 1,
      amountMinor: o.totalMinor,
    })),
  };
  expect((await till.bulkCollect(outlet, actor, request)).repeated).toBe(false);
  expect((await till.bulkCollect(outlet, actor, request)).repeated).toBe(true);
  expect(await db.cashCollection.count({ where: { shiftId: shift.id } })).toBe(2);
});
import { dailyReview, closeCommand } from './daily-review.js';
it('separates fulfilment from settlement, requires independent evidence for quiet days and reopens after late activity', async () => {
  const { p, owner, finance, admin, member, outlet, worker, today } = await fixture();
  const from = dayOffset(today, -2),
    through = dayOffset(today, -1);
  type Who = Parameters<typeof dailyReview>[2];
  const get = (u: Who, action?: Parameters<typeof dailyReview>[5]) =>
    db.$transaction((tx) => dailyReview(tx, p, u, from, through, action));
  await expect(get(worker)).rejects.toThrow();
  await expect(get(await member('manager', outlet))).rejects.toThrow();
  const director = await member('director');
  expect((await get(director)).rights.manage).toBe(false);
  const order = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      number: uuid(),
      placedAt: new Date(from + 'T10:00Z'),
      subtotalMinor: 12000,
      totalMinor: 12000,
      serviceChargeMinor: 0,
      taxMinor: 0,
      paymentMethod: 'manual_pos',
      currency: 'NGN',
    },
  });
  await db.payment.create({
    data: {
      orderId: order.id,
      provider: 'manual',
      method: 'manual_pos',
      currency: 'NGN',
      idempotencyKey: uuid(),
      amountMinor: 12000,
      status: 'captured',
      capturedAt: new Date(from + 'T10:01Z'),
    },
  });
  expect(
    (await db.$transaction(async (tx) => activation(tx, p, await reviewPlan(tx, p)))).low,
  ).toEqual([]);
  await db.$executeRaw`insert into prep_orders(order_id,source,policy_revision,rule) values(${order.id},${outlet},1,'{}')`;
  const ticket = uuid();
  await db.$executeRaw`insert into prep_tickets(id,order_id,destination,section,lines,stage,change,waiting_since) values(${ticket},${order.id},${outlet},'drinks','[]','waiting','new',now()-interval '6 minutes')`;
  const open = (await get(director)).items.find((i) => i.id === 'prep/' + ticket);
  expect(open).toMatchObject({
    overdue: true,
    status: 'Awaiting acknowledgement',
    value: 0,
    due: 0,
  });
  const ack = closeCommand.parse({
    id: open!.id,
    version: open!.version,
    owner: finance.id,
    from,
    through,
    due: today,
    decision: 'Acknowledge',
    revision: 0,
    note: 'Checking with station',
  });
  await expect(get(director, ack)).rejects.toThrow();
  await expect(get(admin, ack)).rejects.toThrow();
  await get(finance, ack);
  expect((await get(owner)).cases.find((c) => c.id === open!.id)?.state).toBe('Acknowledged');
  await expect(get(finance, ack)).rejects.toThrow();
  await db.$executeRaw`update prep_tickets set stage='accepted',accepted_at=now() where id=${ticket}`;
  expect((await get(finance)).items.find((i) => i.id === 'prep/' + ticket)).toMatchObject({
    overdue: false,
    status: 'In preparation',
  });
  await db.$executeRaw`delete from prep_tickets where id=${ticket}`;
  await db.$executeRaw`delete from prep_orders where order_id=${order.id}`;
  const r = await get(owner);
  expect(r.items.find((x) => x.category === 'Orders')).toMatchObject({ due: 0, pending: true });
  expect(r.items.find((x) => x.category === 'Collections')).toMatchObject({
    due: 12000,
    status: 'Unmatched',
  });
  expect(r.items.some((x) => x.action === 'NoTrade' && x.at === from)).toBe(false);
  expect(r.items.filter((x) => x.category === 'Credited sales').map((x) => x.value)).toEqual([
    12000,
  ]);
  expect(r.ledger?.balanced).toBe(true);
  const day = r.items.find((x) => x.action === 'NoTrade')!;
  const cmd = closeCommand.parse({
    id: day.id,
    version: day.version,
    owner: finance.id,
    from,
    through,
    due: today,
    decision: 'Submit',
    revision: 0,
    note: 'Confirmed closed for repairs',
  });
  await expect(get(director, cmd)).rejects.toThrow();
  await get(finance, cmd);
  await expect(get(finance, cmd)).rejects.toThrow();
  const agree = { ...cmd, decision: 'Approve' as const, revision: 1 };
  await expect(get(finance, agree)).rejects.toThrow();
  await get(admin, agree);
  expect((await get(owner)).items.some((i) => i.status === 'No trading')).toBe(true);
  await db.order.update({
    where: { id: order.id },
    data: { placedAt: new Date(through + 'T11:00Z') },
  });
  expect((await get(owner)).items.some((i) => i.status === 'No trading')).toBe(false);
  const product = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: uuid(),
      baseNameI18n: { en: 'Drink' },
      baseDescI18n: { en: 'Drink' },
    },
  });
  const offer = await db.outletMenuItem.create({
    data: { outletId: outlet, menuItemId: product.id, priceMinor: 12000 },
  });
  const guest = await db.guestSession.create({
    data: { outletId: outlet, orderChannel: 'staff', qrToken: uuid(), signedTokenHash: uuid() },
  });
  await db.order.update({ where: { id: order.id }, data: { guestSessionId: guest.id } });
  await db.orderItem.create({
    data: {
      orderId: order.id,
      outletMenuItemId: offer.id,
      quantity: 1,
      menuItemSnapshot: { name: 'Drink' },
      unitPriceMinor: 12000,
      linePriceMinor: 12000,
    },
  });
  const bill = (await get(finance)).items.find((i) => i.id === 'order/' + order.id)!;
  expect(bill.action).toBe('Service');
  expect(bill.overdue).toBe(true);
  const policy = {
    ...cmd,
    decision: 'Policy' as const,
    cutoff: 10,
    quick: false,
    priorService: false,
    serviceMinutes: 30,
  };
  await expect(get(finance, policy)).rejects.toThrow();
  await get(owner, policy);
  const locked = await get(owner);
  expect(locked.serviceMinutes).toBe(30);
  expect(locked.items.find((i) => i.id === bill.id)?.action).toBeUndefined();
  await get(owner, { ...policy, revision: 1, priorService: true });
  const refreshed = (await get(finance)).items.find((i) => i.id === bill.id)!;
  expect(refreshed.action).toBe('Service');
  expect(refreshed.version).not.toBe(bill.version);
  const evidence = {
    ...cmd,
    id: bill.id,
    version: refreshed.version,
    note: 'Checked signed pickup record',
  };
  await get(finance, evidence);
  const approve = { ...evidence, decision: 'Approve' as const, revision: 1 };
  await expect(get(finance, approve)).rejects.toThrow();
  await get(admin, approve);
  await expect(get(admin, approve)).rejects.toThrow();
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('completed');
  expect(await db.orderEvent.count({ where: { orderId: order.id, toStatus: 'completed' } })).toBe(
    1,
  );
  expect(await db.payment.count({ where: { orderId: order.id } })).toBe(1);
  const next = await get(finance);
  expect(next.items.find((i) => i.id === bill.id)?.ledger).toBe(0);
  const posted = await db.$transaction((tx) => dailyReview(tx, p, finance, today, today));
  expect(
    posted.items.find((i) => i.category === 'Sales journal' && i.reference === order.number),
  ).toMatchObject({ status: 'Outside placements', value: 12000 });
  expect(next.items.find((i) => i.id === bill.id)).toMatchObject({
    pending: false,
    due: 0,
    value: 12000,
  });
});

it('links a full void once and requires independent MFA owner review for deleted order support', async () => {
  const { p, owner, worker, admin, outlet } = await fixture();
  const { SupportService } = await import('../support/support.module.js');
  const { syncFullVoid } = await import('../support/completed-void.js');
  const service = new SupportService(db, undefined as never);
  const removed = uuid(),
    linked = uuid();
  const o = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      number: uuid(),
      subtotalMinor: 100,
      totalMinor: 100,
      serviceChargeMinor: 0,
      taxMinor: 0,
      paymentMethod: 'manual_pos',
      currency: 'NGN',
      status: 'voided',
    },
  });
  await db.$executeRaw`insert into staff_support_requests (id,property_id,order_id,order_number,requester_id,kind,reason,created_at) values
 (${removed},${p},NULL,'Removed',${worker.id},'void','Removed check',now()-interval '1 minute'),
 (${linked},${p},${o.id},${o.number},${worker.id},'void','Full void',now()-interval '1 minute')`;
  const settings = (await service.config(p)).settings;
  const verified = { ...owner, mfaAt: Date.now() };
  expect((await service.queue(p, owner, settings)).some((i) => i.id === removed)).toBe(false);
  expect((await service.queue(p, verified, settings)).find((i) => i.id === removed)).toMatchObject({
    canAct: false,
    review: true,
    canComplete: false,
  });
  for (const actor of [worker, owner, { ...admin, mfaAt: Date.now() }])
    await expect(
      service.resolve(p, actor, removed, { state: 'declined', note: 'Archived receipt' }),
    ).rejects.toThrow();
  await expect(
    service.resolve(p, verified, removed, { state: 'completed', note: 'Closed' }),
  ).rejects.toThrow();
  await service.resolve(p, verified, removed, { state: 'declined', note: 'Archived receipt' });
  const credit = await db.managerActionRequest.create({
    data: {
      orderId: o.id,
      propertyId: p,
      action: 'void',
      status: 'completed',
      amountMinor: 100,
      requestedBy: admin.id,
      reason: 'Accidental sale',
      idempotencyKey: uuid(),
      executedAt: new Date(),
    },
  });
  for (const actor of [worker.id, admin.id, admin.id])
    await db.$transaction((tx) => syncFullVoid(tx, p, o.id, actor, credit.id));
  expect(
    await db.auditLog.count({ where: { propertyId: p, targetId: { in: [linked, removed] } } }),
  ).toBe(2);
  expect((await service.queue(p, worker, settings)).find((i) => i.id === linked)?.state).toBe(
    'completed',
  );
  expect(await db.managerActionRequest.count({ where: { orderId: o.id } })).toBe(1);
});

it('runs an inspected registered stay, deposit refund, one room posting, independent settlement and night reconciliation', async () => {
  const { p, desk, admin, owner, finance, worker, post, get, today, room, outlet } =
    await fixture();
  await post(owner, 'Duty', {
    assignment: worker.assignment,
    duty: 'Housekeeping',
    action: 'Grant',
  });
  await post(admin, 'RoomType', { room, type: 'DBL', capacity: '2' });
  await seedApproved(p, room);
  const end = dayOffset(today, 1);
  await post(admin, 'Rate', { code: 'DESK', type: 'DBL', start: today, end, nightly: '100' });
  const booking = await post(desk, 'Hold', {
    room,
    plan: 'DESK',
    reference: 'REG1',
    guests: '1',
    minutes: '10',
    start: today,
    end,
  });
  await post(desk, 'Confirm', { booking });
  const arrival = { guest: 'qa-index', registration: 'REF001', guests: '1', booking };
  await expect(post(desk, 'Arrival', arrival)).rejects.toMatchObject({ status: 400 });
  await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
  await post(worker, 'Clean', { room, version: '1' });
  await post(admin, 'Inspect', { room, version: '2', outcome: 'Released' });
  for (const [direction, total] of [
    ['Receipt', '50'],
    ['Refund', '10'],
  ]) {
    const ticket = await post(finance, 'Deposit', {
      direction,
      total,
      booking,
      account: 'Bank',
      reference: direction,
    });
    if (direction === 'Refund')
      await expect(post(finance, 'Approve', { ticket })).rejects.toThrow();
    await post(admin, 'Approve', { ticket });
  }
  const arrivalId = await post(desk, 'Arrival', arrival);
  await post(desk, 'Arrival', arrival, arrivalId);
  await expect(
    post(desk, 'Arrival', { ...arrival, guest: 'different-index' }, arrivalId),
  ).rejects.toMatchObject({ status: 409 });
  const stored = await db.$queryRaw<
    { guest: string }[]
  >`select request->'fields'->>'guest' guest from hotel_evidence where property_id=${p} and id=${arrivalId}`;
  expect(stored).toEqual([{ guest: 'Verified' }]);
  expect(await db.roomStay.count({ where: { roomId: room } })).toBe(1);
  await expect(post(desk, 'Arrival', arrival)).rejects.toMatchObject({ status: 400 });
  const bill = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      number: uuid(),
      roomId: room,
      roomStayId: booking,
      paymentMethod: 'room_charge',
      status: 'completed',
      subtotalMinor: 2500,
      totalMinor: 2500,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  expect((await get(desk)).folios[0].blocked).toBe(true);
  await db.pmsPosting.create({
    data: {
      orderId: bill.id,
      pmsVendor: 'local_ledger',
      pmsFolioRef: 'REG1',
      amountMinor: 2500,
      status: 'posted',
      idempotencyKey: uuid(),
    },
  });
  expect((await get(desk)).folios[0]).toMatchObject({ blocked: false, due: 8500 });
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'GuestPolicy','checkout',jsonb_build_object('json','{"restricted":true,"prepaidOnly":false}'::text),${admin.id})`;
  await expect(
    post(finance, 'Departure', { booking, account: 'Cash', reference: 'OUT001', total: '85' }),
  ).rejects.toMatchObject({ status: 403 });
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) select id,${p},${finance.id},role,array['reception.ledger.checkout'] from role_assignments where "userId"=${finance.id} and "propertyId"=${p}`;
  const late = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      number: uuid(),
      roomId: room,
      paymentMethod: 'cash_on_delivery',
      status: 'placed',
      subtotalMinor: 100,
      totalMinor: 100,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  const checkout = { booking, account: 'Cash', reference: 'OUT001', total: '85' };
  await expect(post(finance, 'Departure', checkout)).rejects.toThrow(/late orders/);
  await db.order.update({ where: { id: late.id }, data: { status: 'cancelled' } });
  const first = await post(finance, 'Departure', checkout);
  await expect(post(finance, 'Departure', checkout)).rejects.toThrow(/Final review/);
  await expect(
    db.pmsPosting.updateMany({ where: { orderId: bill.id }, data: { amountMinor: 2600 } }),
  ).rejects.toThrow(/final review/);
  await post(admin, 'Reject', { ticket: first });
  await db.order.update({ where: { id: late.id }, data: { status: 'cancelled' } });
  const ticket = await post(finance, 'Departure', {
    booking,
    account: 'Cash',
    reference: 'OUT001',
    total: '85',
  });
  await expect(post(finance, 'Approve', { ticket })).rejects.toMatchObject({ status: 403 });
  await post(admin, 'Approve', { ticket });
  expect(
    await db.$queryRaw`select w.state from checkout_events e join hotel_room_work w using(property_id,room) join room_stays s on s.id=e.segment and s."checkedOutAt"=e.departed where e.booking=${booking}`,
  ).toEqual([{ state: 'Rework' }]);
  expect(
    await db.$queryRaw`select kind,amount::int value,parent is not null linked from folio_entries where property_id=${p} and booking=${booking} order by id`,
  ).toEqual([
    { kind: 'advance', value: 5000, linked: false },
    { kind: 'refund', value: -1000, linked: true },
    { kind: 'allocate', value: 4000, linked: true },
    { kind: 'lodging', value: 10000, linked: false },
    { kind: 'settle', value: 8500, linked: false },
  ]);
  const report = await get(finance);
  expect(report.night).toMatchObject({
    cash: 8500,
    bank: 4000,
    room: 10000,
    pos: 2500,
    advances: 0,
    receivable: 0,
  });
  expect(report.bookings[0].state).toBe('Departed');
  expect((await get(admin)).work[0].state).toBe('Rework');
  expect(await db.payment.count({ where: { orderId: bill.id } })).toBe(0);
  const day = dayOffset(today, -1);
  const n = (await get(finance, day)).night!;
  const t = await post(finance, 'Night', {
    day,
    cash: '0',
    bank: '0',
    posted: '0',
    accommodation: '0',
    fingerprint: n.key,
    evidence: 'Register',
  });
  await post(admin, 'Approve', { ticket: t });
  expect((await get(finance, day)).night?.signed).toBe(true);
});

it('allocates trade balances, rejects excess payments and accrues once per calendar month', async () => {
  const { p, owner, outlet, today } = await fixture();
  const entry = (k: string, d: Data) =>
    db.$transaction(async (tx) => {
      await lock(tx, p);
      return manage(await context(tx, p, owner), k, d, uuid(), [
        { account: 'Rent', category: 'Expense' },
      ]);
    });
  const invoice = {
    code: 'I123',
    side: 'Payable',
    location: outlet,
    party: 'Demo',
    ledger: 'Rent',
    day: today,
    total: '125',
    reference: 'INV',
  };
  await expect(entry('TradeBill', { ...invoice, location: uuid() })).rejects.toThrow();
  await entry('TradeBill', invoice);
  await expect(entry('TradeBill', invoice)).rejects.toThrow();
  const payment = { invoice: invoice.code, tender: 'Bank', total: '25', reference: 'bank1' };
  await entry('ApplyBill', payment);
  await expect(entry('ApplyBill', payment)).rejects.toThrow();
  await expect(
    entry('ApplyBill', { ...payment, reference: 'bank2', total: '100.01' }),
  ).rejects.toThrow();
  const state = await db.$transaction(async (tx) =>
    invoices((await context(tx, p, owner)).controls, today),
  );
  expect(state[0].outstanding).toBe('100.00');
  const credit = { invoice: invoice.code, total: '20', reference: 'CN1' };
  await entry('CreditBill', credit);
  await expect(entry('CreditBill', credit)).rejects.toThrow();
  await expect(entry('CreditBill', { ...credit, total: '81', reference: 'CN2' })).rejects.toThrow();
  expect(
    (
      await db.$transaction(async (tx) => invoices((await context(tx, p, owner)).controls, today))
    )[0].outstanding,
  ).toBe('80.00');
  for (const invalid of [[today, today], { day: today }, '2026-02-30']) {
    await expect(
      db.$transaction(async (tx) =>
        managementBook(await context(tx, p, owner), invalid as unknown as string, []),
      ),
    ).rejects.toThrow('Enter one valid report date');
  }
  const book = await db.$transaction(async (tx) =>
    managementBook(await context(tx, p, owner), today, []),
  );
  expect(book.controls.find((c) => c.account === 'Trade payables')).toMatchObject({
    ledger: '80.00',
    invoices: '80.00',
    difference: '0.00',
  });
  expect(book.aging[0].current).toBe('80.00');
  expect(book.activity).toHaveLength(2);
  expect(book.counterparties[0].outstanding).toBe('80.00');
  expect(monthEnds('2028')[1]).toBe('2028-02-29');
  const future = dayOffset(today, 32).slice(0, 7) + '-01';
  await entry('AccrualPlan', {
    code: 'rent',
    location: outlet,
    ledger: 'Rent',
    total: '4',
    reference: 'lease',
    start: future,
    end: dayOffset(future, 30),
  });
  await db.$executeRaw`update hotel_controls set data=jsonb_set(data,'{start}',to_jsonb(${today.slice(0, 7) + '-01'}::text)) where property_id=${p} and kind='AccrualPlan'`;
  await Promise.all([db.$transaction(accrue), db.$transaction(accrue)]);
  const [cost] = await db.$queryRaw<
    { n: string }[]
  >`select sum(amount)::text n from store_postings where property_id=${p} and reference='lease'`;
  expect(Number(cost.n)).toBe(400);
  await entry('Prepay', {
    code: 'annual',
    ledger: 'Rent',
    location: outlet,
    reference: 'lease01',
    total: '100',
  });
  const portion = { code: 'annual', reference: 'release01', total: '40' };
  await entry('RecognisePrepay', portion);
  await expect(entry('RecognisePrepay', portion)).rejects.toThrow();
  await expect(
    entry('RecognisePrepay', { ...portion, reference: 'release02', total: '60.01' }),
  ).rejects.toThrow();
});

async function reservationFixture() {
  const f = await fixture();
  const { room, p, today, post, owner, desk, worker, admin } = f;
  await post(owner, 'Duty', {
    assignment: worker.assignment,
    duty: 'Housekeeping',
    action: 'Grant',
  });
  await post(admin, 'RoomType', { room, type: 'DBL', capacity: '2' });
  await seedApproved(p, room);
  await post(admin, 'Rate', {
    code: 'DESK',
    type: 'DBL',
    start: today,
    end: dayOffset(today, 400),
    nightly: '20000',
  });
  const dates = (a: number, b: number) => ({
    start: dayOffset(today, a),
    end: dayOffset(today, b),
    guests: '1',
  });
  const fields = (a: number, b: number) => ({
    room,
    reference: uuid(),
    plan: 'DESK',
    minutes: '15',
    ...dates(a, b),
  });
  const hold = (a: number, b: number) => post(desk, 'Hold', fields(a, b));
  const search = (a: number, b: number, actor = desk) =>
    db.$transaction(async (tx) =>
      quotes(await context(tx, p, actor), quoteQuery.parse(dates(a, b))),
    );
  const confirm = (booking: string) => post(desk, 'Confirm', { booking });
  async function arrive() {
    const booking = await hold(0, 2);
    await confirm(booking);
    await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
    await post(worker, 'Clean', { room, version: '1' });
    await post(admin, 'Inspect', { room, version: '2', outcome: 'Released' });
    await post(desk, 'Arrival', {
      booking,
      registration: 'REF001',
      guest: 'qa-index',
      guests: '1',
    });
    return booking;
  }
  const claims = () =>
    db.$queryRaw<
      { booking: string; night: string }[]
    >`select booking,night::text from hotel_nights where property_id=${p} order by night`;
  const expire = (id: string) =>
    db.$executeRaw`update hotel_bookings set expires=now()-interval '1 minute' where id=${id}`;
  return { ...f, fields, hold, search, confirm, arrive, claims, expire };
}

it('quotes and reserves adjacent future nights during a registered stay without admitting a second guest', async () => {
  const { hold, search, confirm, arrive, desk, post, room, claims, get } =
    await reservationFixture();
  const later = await hold(4, 5);
  const first = await arrive();
  await confirm(later);
  expect(await search(1, 3)).toEqual([]);
  await expect(hold(1, 3)).rejects.toMatchObject({ status: 400 });
  expect(await search(2, 4)).toMatchObject([{ room, nightly: 2000000 }]);
  const next = await hold(2, 4);
  await confirm(next);
  expect(await search(3, 5)).toEqual([]);
  await expect(
    post(desk, 'Arrival', { booking: next, registration: 'REF002', guest: 'test', guests: '1' }),
  ).rejects.toMatchObject({ status: 400 });
  expect((await claims()).map((r) => r.booking)).toEqual([first, first, next, next, later]);
  expect((await get(desk)).rooms[0].occupied).toBe(true);
});

it('blocks unlinked occupancy at quote, hold and confirmation even for distant dates', async () => {
  const { room, hold, search, confirm } = await reservationFixture();
  const later = await hold(8, 9);
  await db.roomStay.create({
    data: { roomId: room, guestNameDigest: 'fixture', folioRef: 'local' },
  });
  expect(await search(6, 7)).toEqual([]);
  await expect(hold(6, 7)).rejects.toMatchObject({ status: 400 });
  await expect(confirm(later)).rejects.toMatchObject({ status: 400 });
});

it('does not infer checkout for an overdue desk stay', async () => {
  const { arrive, search, hold, confirm } = await reservationFixture();
  const booking = await arrive();
  const later = await hold(5, 6);
  await db.$executeRaw`update hotel_bookings set arrival=arrival-3,departure=departure-3 where id=${booking}`;
  expect(await search(7, 8)).toEqual([]);
  await expect(hold(9, 10)).rejects.toMatchObject({ status: 400 });
  await expect(confirm(later)).rejects.toMatchObject({ status: 400 });
});

it('P08-06 R01 and R03: one room-night survives competing holds and late confirmation', async () => {
  const { hold, claims, expire, confirm } = await reservationFixture();
  const results = await Promise.allSettled([hold(1, 2), hold(1, 2)]);
  const winners = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  expect(winners).toHaveLength(1);
  expect((await claims()).map((row) => row.booking)).toEqual(winners);
  await expire(winners[0]!);
  const replacement = await hold(1, 2);
  await expect(confirm(winners[0]!)).rejects.toMatchObject({ status: 400 });
  await confirm(replacement);
  expect((await claims()).map((row) => row.booking)).toEqual([replacement]);
});

it('serializes competing overlapping holds and maintenance without partial claims', async () => {
  const { p, post, admin, room, hold, claims, search } = await reservationFixture();
  const results = await Promise.allSettled([
    hold(1, 4),
    hold(2, 5),
    post(admin, 'RoomBlock', { room, condition: 'Maintenance', evidence: 'Plumbing' }),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  for (const r of results)
    if (r.status === 'rejected') expect(r.reason).toMatchObject({ status: 400 });
  const maintenance = results[2].status === 'fulfilled';
  const rows = await claims();
  expect(rows).toHaveLength(maintenance ? 0 : 3);
  expect(new Set(rows.map((x) => x.booking)).size).toBe(maintenance ? 0 : 1);
  expect(await db.$queryRaw`select id from hotel_bookings where property_id=${p}`).toHaveLength(
    maintenance ? 0 : 1,
  );
  expect(await search(2, 3)).toEqual([]);
});

it('requires every original night at confirmation and protects an existing hold from maintenance', async () => {
  const { p, post, admin, room, hold, confirm, search } = await reservationFixture();
  const booking = await hold(1, 4);
  await expect(
    post(admin, 'RoomBlock', { room, condition: 'Maintenance', evidence: 'Plumbing' }),
  ).rejects.toMatchObject({ status: 400 });
  await db.$executeRaw`delete from hotel_nights where booking=${booking} and night=(select min(night) from hotel_nights where booking=${booking})`;
  await expect(confirm(booking)).rejects.toMatchObject({ status: 400 });
  expect(await search(1, 2)).toEqual([]);
  await expect(hold(1, 2)).rejects.toMatchObject({ status: 400 });
  expect(await db.$queryRaw`select state from hotel_bookings where property_id=${p}`).toEqual([
    { state: 'Held' },
  ]);
});

it('cleans expired claims without a page view, preserving active and confirmed claims', async () => {
  const { p, hold, confirm, expire, claims, search } = await reservationFixture();
  const a = await hold(0, 1),
    b = await hold(1, 2),
    d = await hold(2, 3);
  await confirm(d);
  await expire(a);
  expect(await search(0, 1)).toHaveLength(1);
  await expect(confirm(a)).rejects.toMatchObject({ status: 400 });
  const sweep = new HoldExpiry(db);
  await Promise.all([sweep.tick(), sweep.tick()]);
  expect((await claims()).map((x) => x.booking)).toEqual([b, d]);
  expect(
    await db.$queryRaw`select id from hotel_bookings where property_id=${p} and state='Expired'`,
  ).toEqual([{ id: a }]);
  await expire(b);
  await hold(0, 2);
  expect(await claims()).toHaveLength(3);
});

it('limits availability to desk staff and rejects a stale quote while preserving idempotent retries', async () => {
  const { desk, admin, worker, room, post, fields, search, claims } = await reservationFixture();
  await expect(search(3, 4, worker)).rejects.toMatchObject({ status: 403 });
  await expect(search(1, 1)).rejects.toMatchObject({ status: 400 });
  await expect(search(0, 366)).rejects.toMatchObject({ status: 400 });
  const [stale] = await search(1, 2);
  await expect(post(admin, 'RoomType', { room, type: 'DBL', capacity: '3' })).rejects.toThrow();
  await db.$executeRaw`update booking_inventory set version=version+1 where room=${room}`;
  const hold = fields(1, 2);
  await expect(
    post(desk, 'Hold', { ...hold, quoteVersion: stale.quoteVersion }),
  ).rejects.toMatchObject({ status: 409 });
  const [fresh] = await search(1, 2);
  const data = { ...hold, quoteVersion: fresh.quoteVersion };
  const id = await post(desk, 'Hold', data);
  await post(desk, 'Hold', data, id);
  expect(await claims()).toHaveLength(1);
});

it('allows only one future sale under contention while preserving the registered guest', async () => {
  const { arrive, hold, confirm, claims, desk, post, room, search } = await reservationFixture();
  const active = await arrive();
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => hold(3, 6)));
  const winners = results.filter((r) => r.status === 'fulfilled');
  expect(winners).toHaveLength(1);
  for (const r of results)
    if (r.status === 'rejected') expect(r.reason).toMatchObject({ status: 400 });
  const next = winners[0].value;
  await confirm(next);
  expect((await claims()).map((r) => r.booking)).toEqual([active, active, next, next, next]);
  await post(desk, 'Cancel', { booking: next });
  expect(await search(3, 6)).toHaveLength(1);
  expect((await claims()).map((r) => r.booking)).toEqual([active, active]);
  expect(await db.roomStay.count({ where: { roomId: room, checkedOutAt: null } })).toBe(1);
});

it('keeps a maintenance block authoritative after quoting and offers other eligible rooms', async () => {
  const { p, post, admin, desk, room, fields, search, claims } = await reservationFixture();
  const alternative = await db.room.create({ data: { propertyId: p, number: '22' } });
  await post(admin, 'RoomType', { room: alternative.id, type: 'DBL', capacity: '2' });
  await seedApproved(p, alternative.id);
  const [offer] = await search(3, 5);
  await post(admin, 'RoomBlock', { room, condition: 'Maintenance', evidence: 'Repairs' });
  await expect(
    post(desk, 'Hold', { ...fields(3, 5), quoteVersion: offer.quoteVersion }),
  ).rejects.toMatchObject({ status: 400 });
  expect(await search(3, 5)).toMatchObject([{ room: alternative.id }]);
  expect(await claims()).toEqual([]);
});

it('rejects occupancy arriving between a quote and hold unless its departure is safe', async () => {
  const { arrive, search, post, desk, fields, claims } = await reservationFixture();
  const [offer] = await search(1, 2);
  await arrive();
  await expect(
    post(desk, 'Hold', { ...fields(1, 2), quoteVersion: offer.quoteVersion }),
  ).rejects.toMatchObject({ status: 400 });
  expect(await claims()).toHaveLength(2);
});

async function lifecycleFixture() {
  const f = await reservationFixture();
  const { post, desk, fields, today, room, finance, admin, get } = f;
  const meta = { bookingSource: 'Phone', contactRef: 'CONTACT-4', termsRef: 'FLEX-2026' };
  const enquiry = () =>
    post(desk, 'Enquiry', {
      ...meta,
      room,
      reference: uuid(),
      plan: 'DESK',
      start: today,
      end: dayOffset(today, 2),
      guests: '2',
    });
  const reserve = async (a = 0, b = 2) => {
    const booking = await post(desk, 'Hold', { ...fields(a, b), ...meta });
    await post(desk, 'Confirm', { booking, bookingRevision: '1' });
    return booking;
  };
  const amend = (booking: string, a: number, b: number, bookingRevision = '2') => ({
    booking,
    bookingRevision,
    room,
    plan: 'DESK',
    guests: '2',
    start: dayOffset(today, a),
    end: dayOffset(today, b),
    agreedTotal: String((b - a) * 20000),
    consentRef: 'SIGNED-12',
  });
  const payment = async (booking: string, direction: string, total: string) => {
    const ticket = await post(finance, 'Deposit', {
      booking,
      direction,
      total,
      account: 'Bank',
      reference: uuid(),
    });
    await post(admin, 'Approve', { ticket });
  };
  const readBooking = async (id: string) => (await get(desk)).bookings.find((b) => b.id === id)!;
  return { ...f, enquiry, meta, reserve, amend, payment, readBooking };
}

it('lifecycle: enquiry is non-blocking and converts once using its original reference and terms', async () => {
  const { enquiry, post, desk, finance, claims, get, readBooking } = await lifecycleFixture();
  const booking = await enquiry();
  const original = await readBooking(booking);
  expect(original).toMatchObject({
    source: 'Phone',
    partySize: 2,
    contactRef: 'CONTACT-4',
    termsRef: 'FLEX-2026',
    state: 'Enquiry',
    expires: null,
    responsible: desk.name,
  });
  expect((await get(finance)).bookings[0].contactRef).toBeNull();
  expect(await claims()).toHaveLength(0);
  await expect(post(desk, 'Confirm', { booking })).rejects.toThrow();
  const conversion = { booking, bookingRevision: '1', minutes: '15' };
  const request = await post(desk, 'Convert', conversion);
  await post(desk, 'Convert', conversion, request);
  expect(await claims()).toHaveLength(2);
  await post(desk, 'Confirm', { booking, bookingRevision: '2' });
  expect(await readBooking(booking)).toMatchObject({
    reference: original.reference,
    state: 'Confirmed',
    termsRef: original.termsRef,
  });
});

it('lifecycle: a competing reservation blocks conversion without losing the enquiry', async () => {
  const { enquiry, post, desk, reserve, readBooking, claims } = await lifecycleFixture();
  const booked = await reserve();
  const booking = await enquiry();
  await expect(
    post(desk, 'Convert', { booking, bookingRevision: '1', minutes: '10' }),
  ).rejects.toThrow();
  expect((await readBooking(booking)).state).toBe('Enquiry');
  expect((await claims()).map((row) => row.booking)).toEqual([booked, booked]);
  await post(desk, 'Cancel', { booking, bookingRevision: '1' });
  expect((await readBooking(booking)).state).toBe('Cancelled');
});

it('lifecycle: extend dates, preserve advances, replay once and reject stale changes', async () => {
  const { p, amend, reserve, post, desk, readBooking, claims, payment } = await lifecycleFixture();
  const booking = await reserve();
  await payment(booking, 'Receipt', '10000');
  const update = amend(booking, 0, 4);
  const request = await post(desk, 'Amend', update);
  await post(desk, 'Amend', update, request);
  await expect(post(desk, 'Amend', { ...update, guests: '1' }, request)).rejects.toMatchObject({
    status: 409,
  });
  await expect(post(desk, 'Amend', update)).rejects.toMatchObject({ status: 409 });
  await expect(post(desk, 'Cancel', { booking, bookingRevision: '2' })).rejects.toMatchObject({
    status: 409,
  });
  expect(await readBooking(booking)).toMatchObject({
    state: 'Confirmed',
    revision: 3,
    deposit: '1000000',
    partySize: 2,
    departure: update.end,
    termsRef: 'FLEX-2026',
  });
  expect(await claims()).toHaveLength(4);
  expect(
    await db.$queryRaw`select request->>'reason' as reason,request#>>'{fields,consentRef}' as consent from hotel_evidence where property_id=${p} and operation='Amend'`,
  ).toEqual([{ reason: 'QA reference', consent: 'SIGNED-12' }]);
});

it('lifecycle: a conflicting extension or wrong agreed price leaves all original claims untouched', async () => {
  const { amend, reserve, post, desk, claims, readBooking } = await lifecycleFixture();
  const booking = await reserve();
  await reserve(3, 5);
  const before = await claims(),
    record = await readBooking(booking);
  await expect(post(desk, 'Amend', amend(booking, 1, 4))).rejects.toThrow();
  await expect(
    post(desk, 'Amend', { ...amend(booking, 0, 3), agreedTotal: '1' }),
  ).rejects.toThrow();
  expect(await claims()).toEqual(before);
  expect(await readBooking(booking)).toEqual(record);
});

it('lifecycle: simultaneous replacement requests cannot displace each other', async () => {
  const { amend, reserve, post, desk, claims, readBooking } = await lifecycleFixture();
  const first = await reserve(1, 3),
    second = await reserve(4, 6);
  const before = await claims();
  const results = await Promise.allSettled(
    [first, second].map((id) => post(desk, 'Amend', amend(id, 7, 9))),
  );
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const loser = results[0].status === 'rejected' ? first : second;
  expect((await readBooking(loser)).revision).toBe(2);
  expect((await claims()).filter((r) => r.booking === loser)).toEqual(
    before.filter((r) => r.booking === loser),
  );
  expect(await claims()).toHaveLength(4);
});

it('lifecycle: changing a held room preserves expiry and rejects external rooms and expired requests', async () => {
  const { p, admin, desk, hold, amend, post, readBooking, expire, claims } =
    await lifecycleFixture();
  const booking = await hold(1, 2);
  const deadline = (await readBooking(booking)).expires;
  const other = await fixture();
  await expect(
    post(desk, 'Amend', { ...amend(booking, 1, 2, '1'), room: other.room }),
  ).rejects.toThrow();
  const room = (await db.room.create({ data: { propertyId: p, number: '45' } })).id;
  await post(admin, 'RoomType', { room, type: 'DBL', capacity: '2' });
  await seedApproved(p, room);
  await post(desk, 'Amend', { ...amend(booking, 2, 5, '1'), room });
  expect(await readBooking(booking)).toMatchObject({ room, expires: deadline, state: 'Held' });
  expect(await claims()).toHaveLength(3);
  await expire(booking);
  await expect(post(desk, 'Amend', amend(booking, 2, 5))).rejects.toThrow();
  await expect(post(desk, 'Confirm', { booking, bookingRevision: '2' })).rejects.toThrow();
});

it('lifecycle: finance must finish review and refund before cancellation', async () => {
  const { post, desk, admin, finance, reserve, claims, readBooking, payment, amend } =
    await lifecycleFixture();
  const booking = await reserve();
  const cancel = { booking, bookingRevision: '2' };
  const ticket = await post(finance, 'Deposit', {
    booking,
    direction: 'Receipt',
    account: 'Bank',
    total: '30000',
    reference: uuid(),
  });
  expect((await readBooking(booking)).financePending).toBe(true);
  await expect(post(desk, 'Cancel', cancel)).rejects.toThrow();
  await post(admin, 'Approve', { ticket });
  await expect(post(desk, 'Cancel', cancel)).rejects.toThrow();
  await expect(post(desk, 'Amend', amend(booking, 0, 1))).rejects.toThrow();
  await payment(booking, 'Refund', '30000');
  await expect(post(desk, 'Cancel', { ...cancel, fee: '100' })).rejects.toThrow();
  const id = await post(desk, 'Cancel', cancel);
  await post(desk, 'Cancel', cancel, id);
  expect(await claims()).toEqual([]);
  expect(await readBooking(booking)).toMatchObject({ state: 'Cancelled', deposit: '0' });
  await expect(payment(booking, 'Receipt', '1000')).rejects.toThrow();
});

it('lifecycle: no-show requires a missed local arrival and clears only the missed booking after refund', async () => {
  const { reserve, desk, worker, payment, post, claims, readBooking, arrive } =
    await lifecycleFixture();
  const booking = await reserve();
  const mark = { booking, bookingRevision: '2' };
  await expect(post(desk, 'NoShow', mark)).rejects.toThrow();
  await payment(booking, 'Receipt', '5000');
  await db.$executeRaw`update hotel_bookings set arrival=arrival-1 where id=${booking}`;
  await db.$executeRaw`insert into hotel_nights select property_id,room,arrival,id from hotel_bookings where id=${booking}`;
  await expect(post(desk, 'NoShow', mark)).rejects.toThrow();
  await payment(booking, 'Refund', '5000');
  await expect(post(worker, 'NoShow', mark)).rejects.toMatchObject({ status: 403 });
  await expect(post(desk, 'NoShow', { ...mark, fee: '30' })).rejects.toThrow();
  const id = await post(desk, 'NoShow', mark);
  await post(desk, 'NoShow', mark, id);
  expect((await readBooking(booking)).state).toBe('No-show');
  expect(await claims()).toHaveLength(0);
  const active = await arrive();
  await expect(post(desk, 'NoShow', { ...mark, booking: active })).rejects.toThrow();
  await expect(post(desk, 'Cancel', { booking: active })).rejects.toThrow();
});

it('lifecycle: duplicate references, incomplete source details, personal contacts and invalid capacity are refused', async () => {
  const { post, desk, fields, meta, claims, readBooking, amend } = await lifecycleFixture();
  const request = { ...fields(0, 2), ...meta };
  await expect(
    post(desk, 'Hold', { ...request, contactRef: 'guest@example.invalid' }),
  ).rejects.toThrow();
  await expect(post(desk, 'Hold', { ...request, bookingSource: 'Invalid' })).rejects.toThrow();
  await expect(post(desk, 'Hold', { ...fields(0, 2), contactRef: 'C-22' })).rejects.toThrow();
  const booking = await post(desk, 'Hold', request);
  await expect(
    post(desk, 'Hold', { ...fields(4, 5), ...meta, reference: request.reference }),
  ).rejects.toThrow();
  await expect(
    post(desk, 'Amend', { ...amend(booking, 0, 2, '1'), guests: '3' }),
  ).rejects.toThrow();
  expect((await readBooking(booking)).partySize).toBe(1);
  expect(await claims()).toHaveLength(2);
});

async function seedApproved(p: string, room: string) {
  await db.$executeRaw`insert into booking_categories(property_id,code,label,capacity,adults,children,beds,amenities)
 select ${p},data->>'type','Fixture',2,2,0,0,'' from hotel_controls where property_id=${p} and kind='RoomType' and code=${room} on conflict do nothing`;
  await db.$executeRaw`insert into booking_inventory(property_id,room,legacy_id,category,capacity,verified_by,approved_by)
 select ${p},code,code,data->>'type',2,author,author from hotel_controls where property_id=${p} and kind='RoomType' and code=${room}`;
}

async function register() {
  const f = await fixture();
  const { owner, p, room, admin, worker, post } = f;
  const reason = 'Physical check QA';
  const run = (input: object, user = owner) =>
    db.$transaction((tx) => inventoryAction(tx, p, user, inventoryInput.parse(input)));
  const snapshot = () => db.$transaction((tx) => inventorySnapshot(tx, p, owner));
  const row = {
    legacy: 'A-001',
    number: '21',
    category: 'DBL',
    floor: '1',
    wing: 'East',
    section: '',
    capacity: 2,
  };
  const preview = async (rows = [row]) => {
    const result = await run({ action: 'preview', rows });
    if (!('preview' in result)) throw Error('No preview');
    return result;
  };
  async function save(rows = [row]) {
    return run({ action: 'import', rows, reason, token: (await preview(rows)).token });
  }
  const act = (action: string, version: number, fields: object = {}) =>
    run({ action, selection: [{ id: room, version }], reason, ...fields });
  async function inspect(version: number) {
    if (!version)
      await post(owner, 'Duty', {
        assignment: worker.assignment,
        duty: 'Housekeeping',
        action: 'Grant',
      });
    await post(admin, 'Assign', { room, worker: worker.id, version: String(version) });
    await post(worker, 'Clean', { room, version: String(version + 1) });
    await post(admin, 'Inspect', { room, version: String(version + 2), outcome: 'Released' });
  }
  await run({
    action: 'category',
    code: 'DBL',
    label: 'Double',
    capacity: 2,
    adults: 2,
    children: 1,
    beds: 0,
    amenities: 'Step free',
    reason,
  });
  return { ...f, reason, row, run, act, preview, save, snapshot, inspect };
}
it('inventory isolates hotels and rejects duplicate, excessive, stale and unauthorised changes', async () => {
  const a = await register(),
    b = await register();
  const { row, preview, save, act, run, desk, snapshot, reason } = a;
  expect(() =>
    inventoryInput.parse({ action: 'preview', rows: [{ ...row, capacity: 0 }] }),
  ).toThrow();
  await expect(run({ action: 'preview', rows: [row] }, desk)).rejects.toMatchObject({
    status: 403,
  });
  for (const bad of [
    { ...row, legacy: 'other' },
    { ...row, number: '22' },
    { ...row, capacity: 3, legacy: 'b', number: '23' },
  ]) {
    expect((await preview([row, bad])).preview[1].error).toBeTruthy();
    await expect(save([row, bad])).rejects.toThrow();
  }
  const { token } = await preview();
  await save();
  await b.save();
  await expect(run({ action: 'import', rows: [row], reason, token })).rejects.toMatchObject({
    status: 409,
  });
  await expect(act('verify', 1, { selection: [{ id: b.room, version: 1 }] })).rejects.toThrow();
  await expect(save()).resolves.toEqual({ count: 0 });
  await save([{ ...row, number: '001' }]);
  expect((await snapshot()).rooms[0]).toMatchObject({ number: '001', id: a.room, version: 2 });
  expect((await b.snapshot()).rooms[0]).toMatchObject({ number: '21', id: b.room });
  await act('retire', 2);
  expect((await snapshot()).history).toHaveLength(4);
  expect((await snapshot()).rooms[0].retired).toBe(true);
});
it('inventory requires verified release and activation and keeps scheduled repairs out of quotes', async () => {
  const { act, room, admin, post, save, inspect, snapshot, p, today, desk } = await register();
  const day = (n: number) => dayOffset(today, n);
  const search = (n: number) =>
    db.$transaction(async (tx) =>
      quotes(await context(tx, p, desk), { start: day(n), end: day(n + 1), guests: 1 }),
    );
  await save();
  await post(admin, 'Rate', {
    code: 'DESK',
    type: 'DBL',
    start: today,
    end: day(400),
    nightly: '20000',
  });
  expect(await search(1)).toHaveLength(0);
  await expect(act('activate', 1)).rejects.toThrow();
  await act('verify', 1);
  await expect(act('activate', 2)).rejects.toThrow();
  await inspect(0);
  await act('activate', 2);
  await expect(act('retire', 2)).rejects.toMatchObject({ status: 409 });
  await act('block', 3, { starts: day(2), ends: day(4) });
  expect(await search(1)).toHaveLength(1);
  expect(await search(3)).toHaveLength(0);
  expect(await search(4)).toHaveLength(1);
  await act('block', 4, { starts: today, ends: null });
  const restriction = (await snapshot()).restrictions[0].id;
  expect(await search(6)).toHaveLength(0);
  await expect(act('clear', 5, { restriction })).rejects.toThrow();
  await inspect(3);
  await act('clear', 5, { restriction });
  expect((await search(6))[0].room).toBe(room);
  expect(await search(3)).toHaveLength(0);
});
it('inventory serialises competing maintenance and reservation writes and protects promises', async () => {
  const { p, room, owner, hold, today, search } = await reservationFixture();
  const change = (action: string, extra: object = {}) =>
    db.$transaction((tx) =>
      inventoryAction(
        tx,
        p,
        owner,
        inventoryInput.parse({
          action,
          selection: [{ id: room, version: 1 }],
          reason: 'Test protection',
          ...extra,
        }),
      ),
    );
  const block = () => change('block', { starts: dayOffset(today, 2), ends: null });
  const results = await Promise.allSettled([hold(2, 4), block()]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await search(2, 4)).toHaveLength(0);
  await hold(0, 1);
  const version = results[1].status === 'fulfilled' ? 2 : 1;
  await expect(change('retire', { selection: [{ id: room, version }] })).rejects.toThrow();
  const preview = await db.$transaction((tx) =>
    inventoryAction(
      tx,
      p,
      owner,
      inventoryInput.parse({
        action: 'preview',
        rows: [
          {
            number: '22',
            legacy: room,
            category: 'DBL',
            capacity: 2,
            floor: '1',
            wing: '',
            section: '',
          },
        ],
      }),
    ),
  );
  expect(preview).toMatchObject({
    preview: [{ error: 'Resolve live stay or reservations first' }],
  });
});

it('inventory enforces delegated grants, revocation, and legacy update and delete guards', async () => {
  const { p, room, desk, act, run, save, reason } = await register();
  await save();
  const legacy = new AdminLocationService(db);
  await expect(
    legacy.updateRoom(room, { number: '21', directions: 'East lift' }),
  ).resolves.toMatchObject({ directions: 'East lift' });
  await expect(legacy.updateRoom(room, { number: '22' })).rejects.toMatchObject({ status: 409 });
  await expect(legacy.removeRoom(room)).rejects.toMatchObject({ status: 409 });
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks)
 values(${desk.assignment},${p},${desk.id},'front_desk',array['booking.view','booking.verify'])`;
  const selection = [{ id: room, version: 1 }];
  await expect(run({ action: 'retire', selection, reason }, desk)).rejects.toMatchObject({
    status: 403,
  });
  await run({ action: 'verify', selection, reason }, desk);
  await act('retire', 2);
  await db.$executeRaw`update staff_page_grants set tasks=array['booking.view'] where assignment_id=${desk.assignment}`;
  await expect(
    run({ action: 'verify', selection: [{ id: room, version: 3 }], reason }, desk),
  ).rejects.toMatchObject({ status: 403 });
});

it('inventory enforces sale periods, horizon, turnaround, capacity and reapproval', async () => {
  const { room, p, owner, search, today, post, admin, worker, hold } = await reservationFixture();
  const act = (action: string, version: number, extra: object = {}) =>
    db.$transaction((tx) =>
      inventoryAction(
        tx,
        p,
        owner,
        inventoryInput.parse({
          action,
          reason: 'Seasonal rules',
          selection: [{ id: room, version }],
          ...extra,
        }),
      ),
    );
  await act('window', 1, {
    from: dayOffset(today, 2),
    until: dayOffset(today, 10),
    horizon: 8,
    buffer: 1,
  });
  expect(await search(2, 3)).toHaveLength(0);
  await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
  await post(worker, 'Clean', { room, version: '1' });
  await post(admin, 'Inspect', { room, version: '2', outcome: 'Released' });
  await act('activate', 2);
  expect(await search(1, 3)).toHaveLength(0);
  expect(await search(8, 11)).toHaveLength(0);
  expect(await search(8, 10)).toHaveLength(1);
  expect(await search(9, 10)).toHaveLength(0);
  await hold(4, 5);
  expect(await search(3, 4)).toHaveLength(0);
  expect(await search(5, 6)).toHaveLength(0);
  expect(await search(6, 7)).toHaveLength(1);
});

async function priceFixture() {
  const f = await lifecycleFixture();
  const { p, owner, today } = f;
  const reason = 'Tariff QA';
  const run = (data: object, user = owner) =>
    db.$transaction((tx) => pricingAction(tx, p, user, pricingInput.parse(data)));
  const read = () => db.$transaction((tx) => pricingSnapshot(tx, p, owner));
  const band = {
    category: 'Standard',
    name: 'Rack',
    priority: 1,
    start: today,
    end: dayOffset(today, 30),
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    nightly: '40000',
    minStay: 1,
    included: 1,
    extra: '0',
    terms: 'Flexible',
  };
  const tariff = {
    bands: [band],
    floor: '30000',
    maxDiscount: 500,
    tax: 0,
    inclusive: false,
    fee: '0',
  };
  const publish = (changes: object = {}, revision = 1) =>
    run({
      action: 'publish',
      code: 'DESK',
      type: 'DBL',
      tariff: { ...tariff, ...changes },
      revision,
      reason,
    });
  return { ...f, reason, run, read, band, tariff, publish };
}
it('pricing freezes dated service nights, checks stale quotes and uses accepted total on arrival', async () => {
  const { room, desk, admin, post, search, fields, worker, today, publish, band, readBooking } =
    await priceFixture();
  const tomorrow = dayOffset(today, 1);
  await publish({
    bands: [
      band,
      { ...band, priority: 2, start: tomorrow, nightly: '45000', category: 'Seasonal' },
    ],
  });
  const [q] = await search(0, 2);
  expect(q.price.total).toBe(8500000);
  await expect(post(desk, 'Hold', fields(0, 2))).rejects.toMatchObject({ status: 409 });
  const booking = await post(desk, 'Hold', { ...fields(0, 2), quoteVersion: q.quoteVersion });
  await post(desk, 'Confirm', { booking });
  await publish({ bands: [{ ...band, nightly: '65000' }] }, 2);
  expect((await search(2, 3))[0].price.total).toBe(6500000);
  expect((await readBooking(booking)).price).toEqual(q.price);
  await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
  await post(worker, 'Clean', { room, version: '1' });
  await post(admin, 'Inspect', { room, version: '2', outcome: 'Released' });
  await expect(
    post(desk, 'Arrival', { booking, registration: 'REF001', guest: 'qa-index', guests: '2' }),
  ).rejects.toThrow('Amend the booking');
  await post(desk, 'Arrival', { booking, registration: 'REF001', guest: 'qa-index', guests: '1' });
  const stay = await db.roomStay.findUniqueOrThrow({ where: { id: booking } });
  expect(stay.stayCharges).toMatchObject({ accommodation: 8500000 });
  await expect(publish({}, 2)).rejects.toMatchObject({ status: 409 });
});
it('pricing resolves promotions, weekdays, min stay, exclusive departure, uncovered dates and invalid prices', async () => {
  const { publish, band, today, search, run, tariff, reason, desk } = await priceFixture();
  const promo = {
    ...band,
    category: 'Promotional',
    priority: 3,
    minStay: 2,
    nightly: '35000',
    weekdays: [new Date(today).getUTCDay()],
  };
  await publish({ bands: [promo, { ...promo, priority: 2, nightly: '36000' }, band] });
  expect((await search(0, 2))[0].price.lines.map((l) => l.total)).toEqual([3500000, 4000000]);
  expect((await search(0, 1))[0].price.total).toBe(4000000);
  expect(await search(30, 31)).toHaveLength(1);
  expect(await search(30, 32)).toHaveLength(0);
  for (const nightly of ['0', '-1', '1.234', '29999', 'Infinity'])
    await expect(publish({ bands: [{ ...band, nightly }] }, 2)).rejects.toThrow();
  await expect(publish({ bands: [band, band] }, 2)).rejects.toThrow();
  await expect(
    run({ action: 'publish', code: 'NEW', type: 'DBL', revision: 0, tariff, reason }, desk),
  ).rejects.toMatchObject({ status: 403 });
});
it('pricing rounds each service night to kobo and distinguishes inclusive tax and approved fees', async () => {
  const { run, band, today, tariff } = await priceFixture();
  for (const inclusive of [false, true]) {
    const result = await run({
      action: 'preview',
      start: today,
      end: dayOffset(today, 2),
      guests: 2,
      tariff: {
        ...tariff,
        floor: '0',
        tax: 1000,
        fee: '0.03',
        inclusive,
        bands: [{ ...band, category: 'Weekend', nightly: '1', extra: '0.05' }],
      },
    });
    expect(result).toMatchObject({
      price: {
        total: inclusive ? 216 : 238,
        lines: [0, 1].map(() =>
          expect.objectContaining({ tax: inclusive ? 10 : 11, supplement: 5, fee: 3 }),
        ),
      },
    });
  }
});
it('pricing requires independent eligibility and exceptional discount rights, blocks reuse and records both actors', async () => {
  const {
    p,
    desk,
    post,
    run,
    read,
    band,
    reason,
    owner,
    search,
    fields,
    publish,
    enquiry,
    readBooking,
  } = await priceFixture();
  await publish({ bands: [{ ...band, category: 'Negotiated' }] });
  const [q] = await search(0, 2);
  await expect(
    post(desk, 'Hold', { ...fields(0, 2), quoteVersion: q.quoteVersion }),
  ).rejects.toThrow();
  const booking = await enquiry();
  const request = {
    action: 'request',
    booking,
    revision: 1,
    discount: 1000,
    evidence: 'CORP-21',
    reason,
  };
  await expect(run({ ...request, discount: 3000 })).rejects.toThrow();
  await run(request);
  const [review] = (await read()).pending;
  const decision = { action: 'Approve', id: review.id, reason };
  const convert = (revision: string) =>
    post(desk, 'Convert', { booking, bookingRevision: revision, minutes: '15' });
  await expect(convert('1')).rejects.toThrow();
  await expect(run(decision)).rejects.toMatchObject({ status: 403 });
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${desk.assignment},${p},${desk.id},'front_desk',array['pricing.view','pricing.approve'])`;
  await expect(run(decision, desk)).rejects.toMatchObject({ status: 403 });
  await db.$executeRaw`update staff_page_grants set tasks=array_append(tasks,'pricing.exception') where assignment_id=${desk.assignment}`;
  await run(decision, desk);
  await expect(run(decision, desk)).rejects.toThrow();
  await convert('2');
  expect(await readBooking(booking)).toMatchObject({
    total: 7200000,
    state: 'Held',
    price: { approval: review.id },
  });
  expect((await read()).history.map((h) => h.actorId)).toEqual(
    expect.arrayContaining([owner.id, desk.id]),
  );
});
it('pricing preserves historic flat bookings and requires a current amendment review even at the same price', async () => {
  const { p, room, desk, post, publish, band, amend, readBooking, reserve } = await priceFixture();
  const booking = await reserve();
  await db.$executeRaw`update hotel_bookings set price_snapshot=null where id=${booking}`;
  await publish();
  expect(await readBooking(booking)).toMatchObject({ total: 4000000, price: null });
  const change = { ...amend(booking, 1, 3), agreedTotal: '80000' };
  const preview = () =>
    db.$transaction(
      async (tx) =>
        pricedRooms(
          await context(tx, p, desk),
          [{ id: room, number: '' }],
          change.start,
          change.end,
          2,
        )[0].quoteVersion,
    );
  const version = await preview();
  await publish({ bands: [{ ...band, terms: 'Non-refundable' }] }, 2);
  await expect(post(desk, 'Amend', { ...change, quoteVersion: version })).rejects.toMatchObject({
    status: 409,
  });
  expect((await readBooking(booking)).total).toBe(4000000);
  await post(desk, 'Amend', { ...change, quoteVersion: await preview() });
  expect((await readBooking(booking)).price?.lines[0].terms).toBe('Non-refundable');
});
it('pricing binds corporate requests to the approved reason list, property and current tariff', async () => {
  const { publish, band, read, run, enquiry, reason, member, post, desk } = await priceFixture();
  const other = await priceFixture();
  const reviewer = await member('group_admin');
  await publish({ reasons: 'CORP,VIP', bands: [{ ...band, category: 'Corporate' }] });
  const booking = await enquiry();
  const req = {
    action: 'request',
    booking,
    revision: 1,
    evidence: 'COMPANY-21',
    discount: 0,
    reason,
  };
  await expect(run({ ...req, reasonCode: 'INVALID' })).rejects.toThrow();
  await run({ ...req, reasonCode: 'CORP' });
  const [r] = (await read()).pending;
  await expect(other.run({ action: 'Approve', id: r.id, reason })).rejects.toThrow();
  await publish({}, 2);
  await expect(run({ action: 'Approve', id: r.id, reason }, reviewer)).rejects.toMatchObject({
    status: 409,
  });
  await run({ action: 'Reject', id: r.id, reason }, reviewer);
  await expect(
    post(desk, 'Convert', { booking, bookingRevision: '1', minutes: '15' }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await read()).pending).toHaveLength(0);
});
it('pricing serialises competing publications and prevents deposits above the frozen total', async () => {
  const { publish, band, run, tariff, reason, search, fields, desk, post, payment, readBooking } =
    await priceFixture();
  const results = await Promise.allSettled([publish(), publish()]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  await run({
    action: 'publish',
    code: 'EXTRA',
    revision: 0,
    type: 'DBL',
    tariff: { ...tariff, bands: [{ ...band, extra: '1000' }] },
    reason,
  });
  const [q] = (await search(0, 2)).filter((x) => x.plan === 'EXTRA');
  const booking = await post(desk, 'Hold', {
    ...fields(0, 2),
    plan: 'EXTRA',
    quoteVersion: q.quoteVersion,
  });
  await post(desk, 'Confirm', { booking });
  await expect(payment(booking, 'Receipt', '80000.01')).rejects.toThrow();
  expect((await readBooking(booking)).deposit).toBe('0');
});

async function diaryFixture() {
  const f = await reservationFixture();
  const { p, room, admin, owner, worker, today, post } = f;
  const folios = new FolioController(db);
  const service = new RoomChargeService(
    db,
    new PhoneEncryptionService(new ConfigService()),
    new AuditService(db),
  );
  const check = async (id: string) => {
    await post(admin, 'Assign', { room: id, worker: worker.id, version: '0' });
    await post(worker, 'Clean', { room: id, version: '1' });
    await post(admin, 'Inspect', { room: id, version: '2', outcome: 'Released' });
  };
  const at = (n: number, time: string) => dayOffset(today, n) + 'T' + time;
  const instant = (n: number, time: string) => new Date(at(n, time) + ':00+01:00');
  const slot = (n: number, start: string, end: string) =>
    timedRooms(db, p, room, instant(n, start), instant(n, end), 'interval');
  const configure = (action: string, version: number, extra: object = {}) =>
    db.$transaction((tx) =>
      inventoryAction(
        tx,
        p,
        owner,
        inventoryInput.parse({
          action,
          selection: [{ id: room, version }],
          reason: 'Diary check',
          ...extra,
        }),
      ),
    );
  await configure('window', 1, {
    from: null,
    until: null,
    horizon: 365,
    buffer: 0,
    checkin: '14:00',
    checkout: '12:00',
    turnover: 60,
  });
  await check(room);
  await configure('activate', 2);
  const walk = (end?: string, user = owner) =>
    service.syncStay(
      { roomId: room, guestName: 'Test guest', folioRef: uuid(), expectedDeparture: end },
      user,
    );
  const revise = (id: string, end: string, revision = 1, user = owner) =>
    folios.update(id, user, {
      action: 'departure',
      revision,
      expectedDeparture: end,
      reason: 'Guest requested change',
    });
  return { ...f, check, slot, walk, revise, configure, at, instant, service, folios };
}

it('shared diary applies hotel time and turnover to walk-ins, later overnight sales and actual checkout', async () => {
  const { walk, at, slot, search, hold, confirm, room, owner, folios, instant, service, p } =
    await diaryFixture();
  const stay = await walk(at(1, '14:00'));
  const [r] = await folios.rooms(owner);
  expect(r.stays[0].window?.expectedDeparture).toEqual(instant(1, '14:00'));
  expect(await slot(1, '14:30', '16:00')).toHaveLength(0);
  expect(await slot(1, '15:00', '16:00')).toHaveLength(1);
  expect(await search(1, 2)).toHaveLength(0);
  expect(await search(2, 3)).toHaveLength(1);
  const b = await hold(2, 3);
  await confirm(b);
  await expect(walk(at(1, '13:00'))).rejects.toMatchObject({ status: 409 });
  await expect(service.checkout(room, owner)).rejects.toThrow(/statement/);
  await folios.saveStatement(stay.id, owner, {
    revision: 0,
    accommodation: 0,
    paid: 0,
    other: 0,
    currency: 'NGN',
  });
  await service.checkout(room, owner);
  expect(
    (await db.roomStay.findUniqueOrThrow({ where: { id: stay.id } })).checkedOutAt,
  ).toBeTruthy();
  const state = await db.$transaction((tx) => inventorySnapshot(tx, p, owner));
  expect(state.rooms[0].cleaning).toBe('Rework');
  await expect(walk(at(1, '10:00'))).rejects.toMatchObject({ status: 409 });
});
it('shared diary protects later arrivals, rejects stale extensions and preserves original end on failure', async () => {
  const { walk, hold, at, revise, desk, owner, folios, instant } = await diaryFixture();
  await hold(2, 3);
  await expect(walk(at(2, '13:01'))).rejects.toMatchObject({ status: 409 });
  await expect(walk(at(1, '10:00'), desk)).rejects.toMatchObject({ status: 403 });
  const stay = await walk(at(1, '10:00'));
  await expect(revise(stay.id, at(2, '14:30'))).rejects.toMatchObject({ status: 409 });
  expect((await folios.rooms(owner))[0].stays[0].window?.expectedDeparture).toEqual(
    instant(1, '10:00'),
  );
  await revise(stay.id, at(2, '13:00'));
  await expect(revise(stay.id, at(1, '12:00'))).rejects.toMatchObject({ status: 409 });
  expect((await folios.rooms(owner))[0].stays[0].window?.revision).toBe(2);
});
it('shared diary checks dated maintenance and quarantines unknown and overdue occupancy', async () => {
  const { walk, configure, slot, at, today, search, revise } = await diaryFixture();
  const stay = await walk();
  expect(await search(7, 8)).toHaveLength(0);
  await revise(stay.id, at(1, '10:00'), 0);
  await configure('block', 3, { starts: dayOffset(today, 2), ends: dayOffset(today, 3) });
  expect(await slot(2, '10:00', '12:00')).toHaveLength(0);
  expect(await slot(3, '10:00', '12:00')).toHaveLength(1);
  await expect(revise(stay.id, at(2, '00:01'))).rejects.toMatchObject({ status: 409 });
  await db.$executeRaw`update booking_stay_windows set expected_at=now()-interval '1 minute' where stay=${stay.id}`;
  expect(await search(7, 8)).toHaveLength(0);
  expect(await slot(7, '10:00', '12:00')).toHaveLength(0);
});
it('shared diary moves a local folio once, preserves its window and rejects a conflicting destination', async () => {
  const { walk, at, p, room, folios, check, owner, admin, post, fields, desk, instant } =
    await diaryFixture();
  const destination = (await db.room.create({ data: { propertyId: p, number: '22' } })).id;
  await post(admin, 'RoomType', { room: destination, type: 'DBL', capacity: '2' });
  await seedApproved(p, destination);
  await check(destination);
  const stay = await walk(at(2, '10:00'));
  const request = { action: 'move' as const, roomId: destination, requestId: uuid() };
  await post(desk, 'Hold', { ...fields(2, 3), room: destination });
  await expect(folios.update(stay.id, owner, request)).rejects.toMatchObject({ status: 409 });
  expect((await db.roomStay.findUniqueOrThrow({ where: { id: stay.id } })).checkedOutAt).toBeNull();
  await folios.update(stay.id, owner, {
    action: 'departure',
    revision: 1,
    expectedDeparture: at(1, '10:00'),
    reason: 'Earlier departure',
  });
  const result = await folios.update(stay.id, owner, request);
  expect(await folios.update(stay.id, owner, request)).toEqual(result);
  const segments = await db.$queryRaw<
    { segment: string; room: string; active: boolean }[]
  >`select segment,room,departed is null as active from stay_segments where property_id=${p} and stay=${stay.id} order by active`;
  expect(segments).toEqual([
    { segment: stay.id, room, active: false },
    { segment: result.id, room: destination, active: true },
  ]);
  const rooms = await folios.rooms(owner);
  expect(rooms.find((r) => r.id === room)?.stays).toHaveLength(0);
  expect(rooms.find((r) => r.id === destination)?.stays[0].window?.expectedDeparture).toEqual(
    instant(1, '10:00'),
  );
});
it('shared diary allows only one competing walk-in or manual channel claim', async () => {
  const { walk, at, post, fields, desk, claims, room } = await diaryFixture();
  const results = await Promise.allSettled([
    walk(at(2, '17:00')),
    ...['Website', 'WhatsApp', 'Third party', 'Phone', 'Walk-in'].map((bookingSource) =>
      post(desk, 'Hold', {
        ...fields(1, 2),
        bookingSource,
        contactRef: 'CONTACT-1',
        termsRef: 'PLAN-1',
      }),
    ),
  ]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(
    (await claims()).length +
      (await db.roomStay.count({ where: { roomId: room, checkedOutAt: null } })),
  ).toBe(1);
});

it('shared diary permits exact sync retries and rejects silent replacement of active stays', async () => {
  const { owner, room } = await fixture();
  const service = new RoomChargeService(
    db,
    new PhoneEncryptionService(new ConfigService()),
    new AuditService(db),
  );
  const folioRef = uuid();
  const register = (ref = folioRef) =>
    service.syncStay({ roomId: room, guestName: 'Legacy guest', folioRef: ref }, owner);
  const first = await register();
  const next = await register();
  expect(next.id).toBe(first.id);
  await expect(register(uuid())).rejects.toMatchObject({ status: 409 });
  await expect(service.checkout(room, owner, uuid())).rejects.toMatchObject({ status: 409 });
  expect(
    (await db.roomStay.findUniqueOrThrow({ where: { id: first.id } })).checkedOutAt,
  ).toBeNull();
  await new FolioController(db).update(next.id, owner, {
    action: 'departure',
    revision: 0,
    expectedDeparture: new Date(Date.now() + 3600000).toISOString(),
    reason: 'Confirmed date',
  });
  await expect(register()).rejects.toMatchObject({ status: 409 });
  expect(await db.roomStay.count({ where: { roomId: room, checkedOutAt: null } })).toBe(1);
});
it('shared diary rejects an exact interval across a live hold but releases expired holds and honours hotel times', async () => {
  const { slot, hold, expire, at, walk, configure, today } = await diaryFixture();
  const id = await hold(2, 3);
  expect(await slot(2, '10:00', '13:00')).toHaveLength(1);
  expect(await slot(2, '10:00', '13:01')).toHaveLength(0);
  expect(await slot(3, '12:59', '16:00')).toHaveLength(0);
  expect(await slot(3, '13:00', '16:00')).toHaveLength(1);
  await expect(
    configure('block', 3, { starts: dayOffset(today, 3), ends: null }),
  ).rejects.toThrow();
  await expire(id);
  expect(await slot(2, '10:00', '14:00')).toHaveLength(1);
  await walk(at(2, '12:00'));
  await expect(
    configure('block', 3, { starts: dayOffset(today, 2), ends: null }),
  ).rejects.toThrow();
});

it('reception previews exclude only the selected claim and revalidate versions before amendment', async () => {
  const { p, desk, reserve, readBooking, post, amend, today, claims } = await lifecycleFixture();
  const booking = await reserve(1, 3);
  const preview = (n: number, revision = 2) =>
    db.$transaction(async (tx) =>
      compareOffers(await context(tx, p, desk), {
        start: dayOffset(today, 1),
        end: dayOffset(today, n),
        guests: 2,
        booking,
        revision,
      }),
    );
  const first = await preview(4);
  expect(first.original).toBe(4000000);
  expect(first.offers[0]?.total).toBe(6000000);
  expect((await claims()).length).toBe(2);
  await expect(
    post(desk, 'Amend', { ...amend(booking, 1, 4), quoteVersion: 'invalid' }),
  ).rejects.toMatchObject({ status: 409 });
  const second = await preview(5);
  expect(second.offers[0]?.total).toBe(8000000);
  await reserve(4, 6);
  expect((await preview(5)).offers).toEqual([]);
  await expect(
    post(desk, 'Amend', { ...amend(booking, 1, 5), quoteVersion: second.offers[0]!.version }),
  ).rejects.toThrow();
  expect((await readBooking(booking)).revision).toBe(2);
  await post(desk, 'Amend', { ...amend(booking, 1, 4), quoteVersion: first.offers[0]!.version });
  expect((await readBooking(booking)).total).toBe(6000000);
  await expect(preview(4)).rejects.toMatchObject({ status: 409 });
});
it('validates a walk-in estimate without blocking inventory until an explicit hold', async () => {
  const { p, desk, fields, meta, post, claims, today } = await lifecycleFixture();
  const preview = await db.$transaction(async (tx) =>
    compareOffers(await context(tx, p, desk), {
      start: today,
      end: dayOffset(today, 1),
      guests: 1,
    }),
  );
  const data = {
    ...fields(0, 1),
    ...meta,
    bookingSource: 'Walk-in',
    quoteVersion: preview.offers[0]!.version,
  };
  const { minutes, ...enquiry } = data;
  await expect(post(desk, 'Enquiry', { ...enquiry, quoteVersion: 'stale' })).rejects.toMatchObject({
    status: 409,
  });
  await post(desk, 'Enquiry', enquiry);
  expect(await claims()).toHaveLength(0);
  await post(desk, 'Hold', { ...enquiry, reference: uuid(), minutes });
  expect(await claims()).toHaveLength(1);
  await expect(post(desk, 'Hold', { ...data, reference: uuid() })).rejects.toThrow();
});

it('creates one unassigned turnover on close, protects every generation and never releases on a stale inspection', async () => {
  const { room, p, worker, owner, admin, get, post } = await fixture();
  await post(owner, 'Duty', {
    assignment: worker.assignment,
    duty: 'Housekeeping',
    action: 'Grant',
  });
  const checkIn = () =>
    db.roomStay.create({ data: { roomId: room, guestNameDigest: 'private', folioRef: uuid() } });
  const close = (id: string) =>
    db.roomStay.update({ where: { id }, data: { checkedOutAt: new Date() } });
  const first = await checkIn();
  await expect(post(admin, 'Assign', { room, worker: worker.id, version: '0' })).rejects.toThrow();
  await close(first.id);
  const replay = (id: string) => db.$queryRaw`select start_room_turnover(${id})::text`;
  await Promise.all([replay(first.id), replay(first.id)]);
  expect((await get(admin)).work).toMatchObject([{ worker: null, version: 1, state: 'Rework' }]);
  expect((await get(worker)).work).toEqual([]);
  await post(admin, 'Assign', { room, worker: worker.id, version: '1' });
  await post(worker, 'Clean', { room, version: '2' });
  await post(admin, 'Inspect', { room, version: '3', outcome: 'Released' });
  const next = await checkIn();
  await db
    .$transaction(async (tx) => {
      await tx.roomStay.update({ where: { id: next.id }, data: { checkedOutAt: new Date() } });
      throw Error('rollback');
    })
    .catch((e) => expect(e.message).toBe('rollback'));
  expect((await get(admin)).work[0].state).toBe('Released');
  await close(next.id);
  await replay(first.id);
  await replay(next.id);
  expect(
    await db.$queryRaw`select version from room_turnovers where property_id=${p} order by version`,
  ).toEqual([{ version: 1 }, { version: 5 }]);
  await expect(
    post(admin, 'Inspect', { room, version: '3', outcome: 'Released' }),
  ).rejects.toThrow();
  await expect(post(worker, 'Clean', { room, version: '5' })).rejects.toThrow();
  expect((await get(admin)).work[0]).toMatchObject({ version: 5, state: 'Rework', worker: null });
});

it('orders confirmed arrivals by hotel time, masks booking IDs and alerts on reassignment, overdue work and failed delivery', async () => {
  const { room, p, worker, member, owner, admin, get, post, today } = await fixture();
  const other = await member('runner');
  const second = await db.room.create({ data: { propertyId: p, number: '99', floor: 'Upper' } });
  const policy = { taskGrants: true, showPreparation: true, minutes: 15, priority: true };
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'GuestPolicy','cleaning',${JSON.stringify({ json: JSON.stringify(policy) })}::jsonb,${owner.id})`;
  const sub = await db.webhookSubscription.create({
    data: {
      propertyId: p,
      name: 'Synthetic',
      url: 'https://example.invalid',
      secretEncrypted: 'test',
      events: ['room.service'],
    },
  });
  for (const w of [worker, other])
    await post(owner, 'Duty', { assignment: w.assignment, duty: 'Housekeeping', action: 'Grant' });
  for (const r of [room, second.id]) {
    await post(admin, 'RoomType', { room: r, type: 'DLX', capacity: '2' });
    await seedApproved(p, r);
    await db.$executeRaw`update booking_inventory set arrival_time=${r === room ? '16:00' : '12:00'}::time where room=${r}`;
    const booking = uuid();
    await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state) values(${p},${booking},${r},${'PRIVATE-' + r},${today}::date+1,${today}::date+2,'TEST',10000,'Confirmed')`;
    await post(owner, 'PrepareRoom', {
      booking,
      bookingRevision: '1',
      preparation: 'Shower chair',
    });
    await post(admin, 'Assign', { room: r, worker: worker.id, version: '0' });
  }
  expect((await get(worker)).work).toEqual([]);
  await expect(post(worker, 'Clean', { room, version: '1' })).rejects.toThrow();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${worker.assignment},${p},${worker.id},'runner',array['reception.cleaning.queue','reception.cleaning.clean'])`;
  const jobs = (await get(worker)).work;
  expect(jobs.map((j) => j.number)).toEqual(['99', '21']);
  expect(jobs[0]).toMatchObject({ category: 'DLX', floor: 'Upper', preparation: 'Shower chair' });
  expect(JSON.stringify(jobs)).not.toMatch(/PRIVATE|booking|guest/i);
  await post(admin, 'Assign', { room, worker: other.id, version: '1' });
  await db.$executeRaw`update hotel_room_work set opened_at=now()-interval '23 minutes' where room=${room}`;
  const event = await db.webhookEvent.findFirstOrThrow({
    where: { aggregateId: room, type: 'room.service' },
  });
  await db.webhookDelivery.create({
    data: { subscriptionId: sub.id, eventId: event.id, status: 'dead_letter', attempts: 5 },
  });
  const flagged = (await get(admin)).work.find((j) => j.room === room);
  expect(flagged).toMatchObject({ failed: true, reassigned: true, overdue: true });
  expect((await get(worker)).work.map((j) => j.room)).toEqual([second.id]);
  await post(worker, 'Clean', { room: second.id, version: '1' });
});

it('enforces configured cleaning start and independent staged release after failed inspection', async () => {
  const { room, p, worker, owner, admin, post, get } = await fixture();
  for (const [page, policy] of [
    [
      'cleaning',
      {
        taskGrants: false,
        showPreparation: false,
        minutes: 30,
        priority: true,
        requireStart: true,
      },
    ],
    ['inspection', { separateRelease: true }],
  ] as const) {
    await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'GuestPolicy',${page},${JSON.stringify({ json: JSON.stringify(policy) })}::jsonb,${owner.id})`;
  }
  await post(owner, 'Duty', {
    assignment: worker.assignment,
    duty: 'Housekeeping',
    action: 'Grant',
  });
  await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
  await expect(post(worker, 'Clean', { room, version: '1' })).rejects.toThrow();
  await post(worker, 'StartCleaning', { room, version: '1' });
  expect((await get(worker)).work[0].state).toBe('Cleaning');
  await post(worker, 'Clean', { room, version: '2' });
  await post(admin, 'Inspect', { room, version: '3', outcome: 'Rework' });
  await post(worker, 'StartCleaning', { room, version: '4' });
  await post(worker, 'Clean', { room, version: '5' });
  await post(admin, 'Inspect', { room, version: '6', outcome: 'Released' });
  expect((await get(owner)).work[0].state).toBe('Inspected');
  await expect(post(admin, 'ReleaseRoom', { room, version: '7' })).rejects.toThrow();
  const release = () => post(owner, 'ReleaseRoom', { room, version: '7' });
  const results = await Promise.allSettled([release(), release()]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect((await get(owner)).work[0]).toMatchObject({ state: 'Released', version: 8 });
});

it('binds room checks to hotel settings, tracks faults through reassignment and requires a second inspection', async () => {
  const { p, room, worker, admin, owner, post, get, member, desk } = await fixture();
  const { registerConfig } = await import('../admin/guest-register.js');
  const configure = (page: 'cleaning' | 'inspection', checklist: string[], revision = 0) =>
    db.$transaction(async (tx) => {
      const c = await context(tx, p, owner);
      const { value } = await registerConfig(c, page);
      return registerConfig(c, page, {
        revision,
        reason: 'HotelQA',
        value: { ...value, checklist },
      });
    });
  await expect(configure('cleaning', ['Bath', ' bath '])).rejects.toThrow();
  await configure('cleaning', ['Bath', 'Linen']);
  await configure('inspection', ['Floor']);
  const next = await member('runner');
  for (const person of [worker, next])
    await post(owner, 'Duty', {
      assignment: person.assignment,
      duty: 'Housekeeping',
      action: 'Grant',
    });
  await post(admin, 'Assign', { room, worker: worker.id, version: '0' });
  expect((await get(worker)).forms.Clean?.fields).toContain('cleaningCheckA cleaningCheckB');
  expect((await get(desk)).choices.cleaningCheckA).toBeUndefined();
  const clean = {
    room,
    version: '1',
    cleaningCheckA: 'Pass · Bath',
    cleaningCheckB: 'Fault · Linen',
  };
  await expect(post(worker, 'Clean', { room, version: '1' })).rejects.toThrow();
  await expect(
    post(worker, 'Clean', { ...clean, cleaningCheckA: 'Pass · Sink' }),
  ).rejects.toThrow();
  const fault = await post(worker, 'Clean', clean);
  await post(worker, 'Clean', clean, fault);
  expect((await get(worker)).work[0]).toMatchObject({
    state: 'Rework',
    faults: ['Linen'],
    version: 2,
  });
  await post(admin, 'Assign', { room, worker: next.id, version: '2' });
  expect((await get(worker)).work).toEqual([]);
  expect((await get(next)).forms.Clean?.hint).toContain('Linen');
  await expect(post(worker, 'Clean', { ...clean, version: '3' })).rejects.toThrow();
  const corrected = { ...clean, version: '3', cleaningCheckB: 'Pass · Linen' };
  await post(next, 'Clean', corrected);
  const check = { room, version: '4', outcome: 'Released', inspectionCheckA: 'Fault · Floor' };
  await expect(post(admin, 'Inspect', check)).rejects.toThrow();
  const fail = await post(admin, 'Inspect', { ...check, outcome: 'Rework' });
  const inventory = async () =>
    (await db.$transaction((tx) => inventorySnapshot(tx, p, owner))).rooms[0]?.cleaning;
  expect(await inventory()).toBe('Rework');
  expect((await get(owner)).evidence.find((e) => e.id === fail)?.result).toMatchObject({
    followUp: next.id,
    jobVersion: 5,
  });
  await post(next, 'Clean', { ...corrected, version: '5' });
  const release = { ...check, version: '6', inspectionCheckA: 'Pass · Floor' };
  const results = await Promise.allSettled([
    post(admin, 'Inspect', release),
    post(owner, 'Inspect', release),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect((await get(admin)).work[0]).toMatchObject({ state: 'Released', version: 7, faults: [] });
  expect(await inventory()).toBe('Released');
});

it('rejects occupied release and self-inspection and serialises competing assignments', async () => {
  const { room, owner, admin, worker, post, get } = await fixture();
  for (const duty of ['Housekeeping', 'Inspector'])
    await post(owner, 'Duty', { assignment: worker.assignment, duty, action: 'Grant' });
  const assign = (actor: typeof owner) =>
    post(actor, 'Assign', { room, worker: worker.id, version: '0' });
  const results = await Promise.allSettled([assign(admin), assign(owner)]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  await post(worker, 'Clean', { room, version: '1' });
  const pass = { room, outcome: 'Released', version: '2' };
  await expect(post(worker, 'Inspect', pass)).rejects.toThrow();
  await db.roomStay.create({
    data: { roomId: room, guestNameDigest: 'private', folioRef: uuid() },
  });
  await expect(post(admin, 'Inspect', pass)).rejects.toThrow(/active stay/);
  expect((await get(admin)).work[0]).toMatchObject({ state: 'Cleaned', version: 2 });
});

async function repairFixture() {
  const f = await diaryFixture();
  const { p, room, worker, owner, get, post, today } = f;
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${worker.assignment},${p},${worker.id},'runner',array['repair.complete','repair.verify'])`;
  const { choices } = await get(owner);
  const assignment = {
    assignedEngineer: choices.assignedEngineer.find((s) => s.endsWith(worker.id))!,
    dutyManager: choices.dutyManager[0],
    notifyOutlet: choices.notifyOutlet[0],
  };
  const report = {
    ...assignment,
    room,
    start: today,
    severity: 'Major',
    fault: 'Pipe leak',
    returnDate: dayOffset(today, 1),
    returnTime: '15:00',
  };
  const ticket = async () => (await get(owner)).choices.repairTicket[0];
  const step = async (kind: string, fields: Data = {}, actor = owner) =>
    post(actor, kind, { repairTicket: await ticket(), ...fields });
  return { ...f, assignment, report, ticket, step };
}
it('repair control: extends a closure across a confirmed reservation, preserves nights and notifies management once per change', async () => {
  const {
    owner,
    worker,
    desk,
    p,
    report,
    post,
    hold,
    confirm,
    claims,
    search,
    assignment,
    today,
    ticket,
    get,
    room,
    step,
    configure,
  } = await repairFixture();
  const b = await hold(3, 5);
  await confirm(b);
  const before = await claims();
  await expect(post(desk, 'ReportRepair', report)).rejects.toThrow();
  await expect(
    post(owner, 'ReportRepair', { ...report, assignedEngineer: report.dutyManager + 'x' }),
  ).rejects.toThrow();
  const id = await post(owner, 'ReportRepair', report);
  await post(owner, 'ReportRepair', report, id);
  expect(await search(2, 3)).toHaveLength(1);
  const old = await ticket();
  const extension = {
    ...assignment,
    returnDate: dayOffset(today, 4),
    returnTime: '17:00',
    repairTicket: old,
  };
  const results = await Promise.allSettled([
    post(owner, 'ExtendRepair', extension),
    post(owner, 'ExtendRepair', extension),
  ]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(await search(2, 3)).toHaveLength(0);
  expect(await claims()).toEqual(before);
  const snapshot = await get(owner);
  const reference = snapshot.bookings.find((x) => x.id === b)!.reference;
  expect(snapshot.forms.RepairContact.hint).toContain(reference);
  expect((await get(worker)).forms.FinishRepair.hint).not.toContain(reference);
  expect(
    await db.$queryRaw`select assignee,urgent from staff_desk_items where property_id=${p} order by created`,
  ).toEqual([
    { assignee: owner.id, urgent: false },
    { assignee: owner.id, urgent: true },
  ]);
  await expect(
    step('RepairContact', {
      affectedBooking: 'unrelated',
      alternative: 'Offer room 24',
      contactReference: 'Contact-123',
    }),
  ).rejects.toThrow();
  await step('RepairContact', {
    affectedBooking: reference,
    alternative: 'Offer room 24',
    contactReference: 'Contact-123',
  });
  expect((await get(owner)).forms.RepairContact.hint).toContain('Contact-123');
  await expect(configure('clear', 6, { restriction: id })).rejects.toThrow(/Clear verified repair/);
  expect(snapshot.bookings.find((x) => x.room === room)?.state).toBe('Confirmed');
});
it('repair control: a safety fault during occupancy blocks extensions without evicting the guest', async () => {
  const { report, walk, at, revise, owner, worker, post, step, today, room, search, slot } =
    await repairFixture();
  const stay = await walk(at(1, '11:00'));
  await expect(
    post(owner, 'ReportRepair', { ...report, severity: 'Safety', start: dayOffset(today, 1) }),
  ).rejects.toThrow();
  await post(owner, 'ReportRepair', { ...report, severity: 'Safety' });
  await expect(revise(stay.id, at(2, '10:00'))).rejects.toThrow();
  await expect(
    step('FinishRepair', { workDone: 'Repaired pipe', partsUsed: 'Pipe' }, worker),
  ).rejects.toThrow();
  expect(await search(20, 22)).toHaveLength(0);
  expect(await slot(7, '09:00', '10:00')).toHaveLength(0);
  expect(await db.roomStay.findUnique({ where: { id: stay.id } })).toMatchObject({
    roomId: room,
    checkedOutAt: null,
  });
});
it('repair control: requires engineer evidence, independent verification and fresh cleaning before clearance', async () => {
  const { p, owner, admin, worker, post, report, room, step, get, search, configure } =
    await repairFixture();
  const id = await post(owner, 'ReportRepair', report);
  const work = { workDone: 'Pipe replaced', partsUsed: 'One pipe' };
  await expect(step('FinishRepair', work)).rejects.toThrow();
  await step('FinishRepair', work, worker);
  const review = {
    finding: 'Pass',
    verification: 'Pressure checked',
    verificationReference: 'QA-01',
  };
  await expect(step('VerifyRepair', review, worker)).rejects.toThrow();
  await expect(
    step('VerifyRepair', { finding: 'Pass', verification: 'Checked' }),
  ).rejects.toThrow();
  await step('VerifyRepair', { ...review, finding: 'Fail' });
  await step('FinishRepair', work, worker);
  await step('VerifyRepair', review);
  await expect(step('ClearRepair')).rejects.toThrow();
  const version = (await get(owner)).work[0].version;
  await post(admin, 'Assign', { room, worker: worker.id, version: String(version) });
  await post(worker, 'Clean', { room, version: String(version + 1) });
  await post(admin, 'Inspect', { room, outcome: 'Released', version: String(version + 2) });
  expect(await search(0, 1)).toHaveLength(0);
  const snap = await db.$transaction((tx) => inventorySnapshot(tx, p, owner));
  await expect(configure('clear', snap.rooms[0].version, { restriction: id })).rejects.toThrow(
    /Clear verified repair/,
  );
  await step('ClearRepair');
  expect(await search(0, 1)).toHaveLength(1);
  expect((await get(owner)).choices.repairTicket).toEqual([]);
});
it('repair control: prevents admission and a room move into an independently blocked destination', async () => {
  const { p, admin, owner, post, check, walk, room, at, report, folios } = await repairFixture();
  const destination = (await db.room.create({ data: { propertyId: p, number: '22' } })).id;
  await post(admin, 'RoomType', { room: destination, type: 'DBL', capacity: '2' });
  await seedApproved(p, destination);
  await check(destination);
  await post(owner, 'ReportRepair', { ...report, room: destination });
  const stay = await walk(at(1, '10:00'));
  await expect(
    folios.update(stay.id, owner, { action: 'move', roomId: destination, requestId: uuid() }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await db.roomStay.findUnique({ where: { id: stay.id } })).toMatchObject({
    roomId: room,
    checkedOutAt: null,
  });
});
it('repair control: respects optional parts evidence and task revocation, and refuses a blocked walk-in', async () => {
  const { owner, worker, p, report, post, walk, at, step, get, ticket } = await repairFixture();
  const { registerConfig } = await import('../admin/guest-register.js');
  await db.$transaction(async (tx) =>
    registerConfig(await context(tx, p, owner), 'maintenance', {
      revision: 0,
      reason: 'QA-approval',
      value: { urgentAll: true, requirePartsReference: true, requireVerificationReference: false },
    }),
  );
  await post(owner, 'ReportRepair', report);
  await expect(walk(at(1, '10:00'))).rejects.toMatchObject({ status: 409 });
  const work = { workDone: 'Valve replaced', partsUsed: 'Valve' };
  await expect(step('FinishRepair', work, worker)).rejects.toThrow();
  expect((await get(worker)).forms.FinishRepair.fields).toContain('partsReference');
  const repairTicket = await ticket();
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${worker.assignment}`;
  await expect(
    post(worker, 'FinishRepair', { ...work, partsReference: 'Store-012', repairTicket }),
  ).rejects.toThrow();
  expect((await get(worker)).forms.FinishRepair).toBeUndefined();
});
it('reports departure to release, failed inspection and overdue work with one supervisor handover per daily exception', async () => {
  const { p, room, owner, worker, desk, assignment, report, get, post } = await repairFixture();
  const { registerConfig } = await import('../admin/guest-register.js');
  const configure = (mappings: string) =>
    db.$transaction(async (tx) =>
      registerConfig(await context(tx, p, owner), 'supplies', {
        value: { mappings },
        reason: 'HotelQA',
        revision: 0,
      }),
    );
  await expect(configure('unknown|shared|Linen|Rooms')).rejects.toThrow(/tracked/);
  await expect(configure('A|shared|Linen|Rooms\nA|shared|Minibar|Bar')).rejects.toThrow();
  await configure('');
  const stay = await db.roomStay.create({
    data: {
      roomId: room,
      guestNameDigest: 'private',
      folioRef: uuid(),
      checkedInAt: new Date(Date.now() - 3600000),
    },
  });
  await db.roomStay.update({
    where: { id: stay.id },
    data: { checkedOutAt: new Date(Date.now() - 1200000) },
  });
  let version = (await get(owner)).work.find((x) => x.room === room)!.version;
  await post(owner, 'Assign', { room, worker: worker.id, version: String(version++) });
  await post(worker, 'Clean', { room, version: String(version++) });
  await post(owner, 'Inspect', { room, version: String(version++), outcome: 'Rework' });
  await post(worker, 'Clean', { room, version: String(version++) });
  await post(owner, 'Inspect', { room, version: String(version), outcome: 'Released' });
  await post(owner, 'ReportRepair', report);
  await db.$executeRaw`update hotel_controls set data=jsonb_set(data,'{eta}','"2000-01-01 00:00"') where property_id=${p} and kind='RepairOrder'`;
  const view = await get(owner);
  expect(view.forms.AssignException.hint).toContain('20 min departure to release');
  expect(view.choices.roomException).toEqual([
    expect.stringContaining('Failed inspection'),
    expect.stringContaining('Overdue repair'),
  ]);
  expect((await get(desk)).forms.AssignException).toBeUndefined();
  const fields = {
    roomException: view.choices.roomException[0],
    dutyManager: assignment.dutyManager,
    notifyOutlet: assignment.notifyOutlet,
  };
  await expect(post(desk, 'AssignException', fields)).rejects.toThrow();
  const id = await post(owner, 'AssignException', fields);
  await post(owner, 'AssignException', fields, id);
  await expect(post(owner, 'AssignException', fields)).rejects.toThrow();
  expect((await get(owner)).choices.roomException).toHaveLength(1);
  expect(
    await db.$queryRaw`select id from staff_desk_items where property_id=${p} and title='Daily room exception'`,
  ).toEqual([{ id }]);
});

import { calendar, startDueNights } from './lodging-date.js';
it('lodging date: preserves the finance midnight fix at 22:59 and 23:01 UTC and the Lagos cutoff independently', async () => {
  const { p, owner, get, outlet } = await fixture();
  const check = await db.$queryRaw<
    { calendar: string; business: string }[]
  >`select (t at time zone 'Africa/Lagos')::date::text calendar,lodging_date_at(t,time '04:00')::text business
from unnest(array['2026-12-31T22:59Z','2026-12-31T23:01Z','2027-01-01T02:59:59.999Z','2027-01-01T03:00Z','2027-01-01T03:00:00.001Z']::timestamptz[]) t order by t`;
  expect(check.map((x) => [x.calendar, x.business])).toEqual([
    ['2026-12-31', '2026-12-31'],
    ['2027-01-01', '2026-12-31'],
    ['2027-01-01', '2026-12-31'],
    ['2027-01-01', '2027-01-01'],
    ['2027-01-01', '2027-01-01'],
  ]);
  for (const time of ['22:59', '23:01'])
    await db.order.create({
      data: {
        propertyId: p,
        outletId: outlet,
        number: uuid(),
        placedAt: new Date('2026-12-31T' + time + 'Z'),
        subtotalMinor: 10000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 10000,
        paymentMethod: 'manual_pos',
        currency: 'NGN',
      },
    });
  expect(
    (await get(owner, '2027-01-01')).finance!.days.slice(-2).map((x) => x.outlets[0].pending),
  ).toEqual([1, 1]);
});
async function dateFixture() {
  const f = await fixture();
  const { registerConfig } = await import('../admin/guest-register.js');
  const { p, owner, today, post, get, finance, admin } = f;
  const configure = (
    page: 'business-date' | 'night-audit' | 'folios' | 'night-audit-exceptions',
    value: unknown,
    revision = 0,
  ) =>
    db.$transaction(async (tx) => {
      await lock(tx, p);
      return registerConfig(await context(tx, p, owner), page, {
        value,
        revision,
        reason: 'ApprovedQA',
      });
    });
  await expect(configure('business-date', { enabled: true, cutoff: '24:01' })).rejects.toThrow();
  await configure('night-audit', { autoStart: true, separateGrants: true });
  await configure('business-date', { enabled: true, cutoff: '00:00' });
  const day = dayOffset(today, -1);
  const totals = async () => ({
    day,
    cash: '0',
    bank: '0',
    posted: '0',
    accommodation: '0',
    fingerprint: (await get(owner, day)).night!.key,
    evidence: 'Counted',
  });
  await expect(post(owner, 'Night', await totals())).rejects.toThrow();
  await db.$executeRaw`update lodging_calendar set day=${day}::date where property_id=${p}`;
  for (const [person, task] of [
    [finance, 'night.prepare'],
    [admin, 'night.approve'],
  ] as const)
    await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${person.assignment},${p},${person.id},${person.roles[0].role},array[${task}])`;
  return { ...f, day, totals, configure };
}
it('P08-17 reconciles two consecutive lodging closes and rejects repeat approval', async () => {
  const { p, owner, today, finance, admin, post, get } = await dateFixture();
  const first = dayOffset(today, -2);
  await db.$executeRaw`update lodging_calendar set day=${first}::date where property_id=${p}`;
  for (const day of [first, dayOffset(first, 1)]) {
    const fields = {
      day,
      cash: '0',
      bank: '0',
      posted: '0',
      accommodation: '0',
      fingerprint: (await get(owner, day)).night!.key,
      evidence: 'Counted',
    };
    const ticket = await post(finance, 'Night', fields);
    await post(admin, 'Approve', { ticket });
    await expect(post(admin, 'Approve', { ticket })).rejects.toThrow();
    expect((await calendar(db, p)).day).toBe(dayOffset(day, 1));
    expect((await get(owner, day)).night!.signed).toBe(true);
  }
  expect(
    await db.$queryRaw`select day::text from lodging_runs where property_id=${p} and approved is not null order by day`,
  ).toEqual([{ day: first }, { day: dayOffset(first, 1) }]);
});
it('lodging date: one scheduled or manual run and one independent advancement leave the outlet day open', async () => {
  const { p, owner, day, today, finance, admin, post, totals, configure, outlet, get } =
    await dateFixture();
  const outletDay = await db.businessDay.create({
    data: {
      propertyId: p,
      outletId: outlet,
      businessDate: new Date(day),
      openingFloatMinor: 50000,
      openedBy: owner.id,
    },
  });
  const shift = await db.tillShift.create({
    data: {
      businessDayId: outletDay.id,
      cashierId: owner.id,
      registerName: 'Bar',
      openingMinor: 50000,
    },
  });
  const fields = await totals();
  await expect(post(admin, 'Night', fields)).rejects.toThrow();
  const results = await Promise.allSettled([
    post(finance, 'Night', fields),
    post(finance, 'Night', fields),
    startDueNights(db),
    startDueNights(db),
  ]);
  expect(results.slice(2).every((x) => x.status === 'fulfilled')).toBe(true);
  expect(results.slice(0, 2).filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  const [run] = await db.$queryRaw<
    { ticket: string }[]
  >`select ticket from lodging_runs where property_id=${p}`;
  const ticket = run.ticket;
  await expect(post(finance, 'Approve', { ticket })).rejects.toThrow();
  await expect(configure('business-date', { enabled: true, cutoff: '02:00' }, 1)).rejects.toThrow(
    /pending/,
  );
  const approvals = await Promise.allSettled([
    post(admin, 'Approve', { ticket }),
    post(owner, 'Approve', { ticket }),
  ]);
  expect(approvals.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect((await calendar(db, p)).day).toBe(today);
  expect((await get(owner, day)).night!.signed).toBe(true);
  expect(
    await db.$queryRaw`select day::text,preparer from lodging_runs where property_id=${p} and approved is not null`,
  ).toEqual([{ day, preparer: finance.id }]);
  expect(await db.businessDay.findUnique({ where: { id: outletDay.id } })).toEqual(outletDay);
  expect(await db.tillShift.findUnique({ where: { id: shift.id } })).toEqual(shift);
});
it('lodging date: stale totals require withdrawal and fresh submission, event dates stay immutable', async () => {
  const { p, owner, day, today, finance, admin, post, totals, configure, get } =
    await dateFixture();
  await startDueNights(db);
  const ticket = await post(finance, 'Night', await totals());
  await db.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},'shared','reservation/date-qa','date-qa','Cash','Guest advances',1000)`;
  await expect(post(admin, 'Approve', { ticket })).rejects.toThrow();
  expect((await calendar(db, p)).day).toBe(day);
  await post(finance, 'Withdraw', { ticket });
  const next = await post(finance, 'Night', { ...(await totals()), cash: '10' });
  await post(admin, 'Approve', { ticket: next });
  await configure('business-date', { enabled: true, cutoff: '04:00' }, 1);
  expect((await get(owner, day)).night!.cash).toBe(1000);
  expect((await get(owner, today)).night!.cash).toBe(0);
  expect(
    await db.$queryRaw`select calendar_day::text,business_day::text from lodging_event_dates where property_id=${p}`,
  ).toEqual([{ calendar_day: today, business_day: day }]);
  await expect(
    db.$executeRaw`update lodging_event_dates set business_day=calendar_day where property_id=${p}`,
  ).rejects.toThrow();
});

it('lodging date: revoked grants and pending claims block approval, rejection releases the same run', async () => {
  const { p, room, finance, admin, owner, day, today, post, totals, get } = await dateFixture();
  const booking = uuid(),
    claim = uuid();
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,contact_ref)
values(${p},${booking},${room},'TEST-01',${today}::date,${today}::date+2,'TEST',100,'Confirmed','TEST')`;
  const ticket = await post(finance, 'Night', await totals());
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${admin.assignment}`;
  await expect(post(admin, 'Approve', { ticket })).rejects.toThrow();
  await post(owner, 'Reject', { ticket });
  const fields = await totals();
  const fresh = await post(finance, 'Night', fields);
  await db.$executeRaw`insert into folio_actions(property_id,booking,id,actor,request,result) values(${p},${booking},${claim},${owner.id},'{"op":"claim","method":"transfer"}','{}')`;
  await expect(post(owner, 'Approve', { ticket: fresh })).rejects.toThrow(/unverified/);
  expect((await calendar(db, p)).day).toBe(day);
  await db.$executeRaw`insert into folio_actions(property_id,booking,id,actor,request,result) values(${p},${booking},${uuid()},${owner.id},${JSON.stringify({ op: 'dismiss', claim })}::jsonb,'{}')`;
  const approval = await post(owner, 'Approve', { ticket: fresh });
  await post(owner, 'Approve', { ticket: fresh }, approval);
  expect((await calendar(db, p)).day).toBe(today);
  expect((await get(owner, day)).night?.signed).toBe(true);
  expect(await db.$queryRaw`select ticket from lodging_runs where property_id=${p}`).toEqual([
    { ticket: fresh },
  ]);
});

async function auditFixture() {
  const f = await dateFixture();
  const { p, room, day, today, configure } = f;
  await configure('folios', { enabled: true, nightRun: true, byLine: false, byAmount: false });
  const stay = async (number: string) => {
    const id = uuid(),
      roomId =
        number === '21' ? room : (await db.room.create({ data: { propertyId: p, number } })).id;
    await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,contact_ref)
 values(${p},${id},${roomId},${'QA-' + number},${day}::date,${today}::date+1,'TEST',50000,'Confirmed','TEST')`;
    await db.roomStay.create({
      data: {
        id,
        roomId,
        folioRef: 'QA-' + number,
        source: 'desk_pilot',
        guestNameDigest: 'QA',
        checkedInAt: new Date(day),
        stayCharges: { currency: 'NGN', revision: 1, accommodation: 100000, other: 0, paid: 0 },
      },
    });
    return id;
  };
  const first = await stay('21');
  return { ...f, stay, first };
}
it('night recovery: commits one stay, races two resumed workers and seals once with linked repricing', async () => {
  const { p, post, owner, admin, finance, day, today, totals, first, get, stay } =
    await auditFixture();
  await stay('22');
  const step = async () => ({ day, fingerprint: (await totals()).fingerprint });
  const count = async () =>
    db.$queryRaw`select booking,count(*)::int n,sum(amount)::int amount from folio_entries where property_id=${p} group by booking`;
  expect((await get(owner, day)).night?.audit?.missing).toHaveLength(2);
  await expect(post(admin, 'NightPost', await step())).rejects.toThrow();
  const before = await step();
  const checkpoint = await post(finance, 'NightPost', before);
  await post(finance, 'NightPost', before, checkpoint);
  expect(await count()).toHaveLength(1);
  const resume = await step();
  const result = await Promise.allSettled([
    post(finance, 'NightPost', resume),
    post(owner, 'NightPost', resume),
  ]);
  expect(result.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(await count()).toMatchObject([
    { n: 1, amount: 50000 },
    { n: 1, amount: 50000 },
  ]);
  const ticket = await post(finance, 'Night', await totals());
  const decision = await post(admin, 'Approve', { ticket });
  await post(admin, 'Approve', { ticket }, decision);
  expect((await calendar(db, p)).day).toBe(today);
  const signed = await get(owner, day);
  expect(signed.night?.audit?.charges).toBe(100000);
  expect(signed.night?.signed).toBe(true);
  await expect(
    db.$executeRaw`delete from lodging_reports where property_id=${p}`,
  ).rejects.toThrow();
  await db.$executeRaw`update hotel_bookings set nightly=55000,revision=revision+1 where id=${first}`;
  const { lodging } = await import('./folio-ledger.js');
  const { bookings } = await import('./booking-lifecycle.js');
  await db.$transaction(async (tx) => {
    const c = await context(tx, p, owner);
    await lodging(
      c,
      (await bookings(c)).find((x) => x.id === first)!,
      'revise',
    );
  });
  const revised = await get(owner, day);
  expect(revised.night?.key).toBe(signed.night?.key);
  expect(
    await db.$queryRaw`select posting_day::text,original_day::text from lodging_adjustments where property_id=${p}`,
  ).toEqual(Array(2).fill({ posting_day: today, original_day: day }));
});
it('night recovery: blocks unexplained balances, then automatically fills the missing eligible charge', async () => {
  const { p, first, post, finance, admin, day, today, totals, get } = await auditFixture();
  await db.$executeRaw`update hotel_bookings set deposit=100 where id=${first}`;
  expect((await get(admin, day)).night?.audit?.issues.join()).toContain('advance mismatch');
  const bad = await post(finance, 'Night', await totals());
  await expect(post(admin, 'Approve', { ticket: bad })).rejects.toThrow();
  expect((await calendar(db, p)).day).toBe(day);
  await post(finance, 'Withdraw', { ticket: bad });
  await db.$executeRaw`update hotel_bookings set deposit=0 where id=${first}`;
  const ticket = await post(finance, 'Night', await totals());
  await post(admin, 'Approve', { ticket });
  expect((await calendar(db, p)).day).toBe(today);
  expect((await get(admin, day)).night?.audit?.missing).toEqual([]);
});
it('night recovery: limits pending transfers, requires independent evidence and preserves zero receipts', async () => {
  const { p, first, configure, post, finance, admin, owner, day, totals, get } =
    await auditFixture();
  const claimId = uuid();
  await db.$executeRaw`insert into folio_actions(property_id,booking,id,actor,request,result) values(${p},${first},${claimId},${owner.id},'{"op":"claim","method":"transfer","total":"250"}','{}')`;
  const request = { day, claimId, evidence: 'CASE-12' };
  await expect(post(finance, 'NightCarry', request)).rejects.toThrow();
  await configure('night-audit-exceptions', {
    allowTransfer: true,
    transferLimit: 200,
    resolveHours: 6,
  });
  await expect(post(finance, 'NightCarry', request)).rejects.toThrow();
  await configure(
    'night-audit-exceptions',
    { allowTransfer: true, transferLimit: 300, resolveHours: 6 },
    1,
  );
  const carry = await post(finance, 'NightCarry', request);
  await expect(post(finance, 'Approve', { ticket: carry })).rejects.toThrow();
  await post(admin, 'Approve', { ticket: carry });
  const ticket = await post(finance, 'Night', await totals());
  await expect(post(admin, 'Approve', { ticket })).rejects.toThrow();
  await post(owner, 'Approve', { ticket });
  expect((await get(owner, day)).night).toMatchObject({
    signed: true,
    bank: 0,
    audit: { pending: [{ carried: true }] },
  });
  expect(await db.$queryRaw`select id from folio_pending where property_id=${p}`).toEqual([
    { id: claimId },
  ]);
});
it('night recovery: shows registration, departure and unmatched payment exceptions without posting', async () => {
  const { p, first, day, today, owner, post, get, totals } = await auditFixture();
  const policy = {
    active: true,
    effective: day,
    jurisdiction: 'Lagos',
    form: 'QA',
    idTypes: ['Passport'],
    required: [],
  };
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'GuestPolicy','registration',${JSON.stringify({ json: JSON.stringify(policy) })}::jsonb,${owner.id})`;
  await db.$executeRaw`update hotel_bookings set departure=${today}::date where id=${first}`;
  await db.$executeRaw`insert into folio_entries(property_id,booking,kind,amount,currency,source,actor,service_day) values(${p},${first},'advance',100,'NGN','reservation/orphan',${owner.id},${day}::date)`;
  const audit = (await get(owner, day)).night!.audit!;
  expect(audit.issues.join()).toContain('Registration incomplete');
  expect(audit.issues.join()).toContain('Payment not matched');
  await expect(
    post(owner, 'NightPost', { day, fingerprint: (await totals()).fingerprint }),
  ).rejects.toThrow();
  expect((await get(owner, today)).night!.audit!.issues.join()).toContain('Departure outstanding');
  expect(
    await db.$queryRaw`select id from folio_entries where property_id=${p} and kind='lodging'`,
  ).toEqual([]);
});

import { lodgingReport, reportQuery } from './lodging-reports.js';
import { defaults as registerDefaults } from './registration-gate.js';
async function reportingFixture() {
  const f = await fixture();
  const { p, owner, today } = f;
  const { registerConfig } = await import('../admin/guest-register.js');
  const configure = (page: 'reports' | 'register-reports', value: unknown, revision = 0) =>
    db.$transaction(async (tx) =>
      registerConfig(await context(tx, p, owner), page, { value, revision, reason: 'ReportQA' }),
    );
  const q = { mode: 'management' as const, from: today, to: today, download: false };
  const report = (user: typeof owner, query: unknown = q, hotelView = false) =>
    db.$transaction(async (tx) =>
      lodgingReport(await context(tx, p, user), reportQuery.parse(query), hotelView),
    );
  const settings = {
    ...registerDefaults.reports,
    enabled: true,
    approvedOnly: false,
    downloads: true,
    hotelView: true,
  };
  await expect(report(owner)).rejects.toThrow();
  await configure('reports', settings);
  return { ...f, q, settings, configure, report };
}
it('lodging reports: 15 sold of 20 and NGN 675000 produces 75%, ADR 45000 and RevPAR 33750 without identity leakage', async () => {
  const { p, owner, today, room, report, q, configure, settings } = await reportingFixture();
  for (let i = 0; i < 20; i++) {
    const roomId = i
      ? (await db.room.create({ data: { propertyId: p, number: 'R' + i } })).id
      : room;
    if (i >= 15) continue;
    const id = uuid();
    await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,contact_ref)
 values(${p},${id},${roomId},${'SECRET-' + i},${today}::date,${today}::date+1,'TEST',4500000,'Confirmed','PRIVATE')`;
    await db.roomStay.create({
      data: {
        id,
        roomId,
        folioRef: 'SECRET-' + i,
        source: 'desk_pilot',
        guestNameDigest: 'PRIVATE',
      },
    });
    await db.$executeRaw`insert into folio_entries(property_id,booking,kind,amount,currency,source,actor,service_day,stay) values(${p},${id},'lodging',4500000,'NGN',${'qa/' + i},${owner.id},${today}::date,${id})`;
  }
  const r = await report(owner, q, true);
  expect(r.summary.slice(0, 5).map((x) => x.note.replace(/[^\d./%]/g, ''))).toEqual([
    '15/20',
    '75.00%',
    '675000.00',
    '45000.00',
    '33750.00',
  ]);
  expect(JSON.stringify(r)).not.toMatch(/PRIVATE|SECRET/);
  await configure('reports', { ...settings, approvedOnly: true }, 1);
  expect((await report(owner)).summary[1].note).toBe('—');
});
import { FoundationController } from './foundation.controller.js';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
it('R10 logs cross-property refusal in the authenticated scope without guest or query data', async () => {
  const a = await reportingFixture(),
    b = await reportingFixture();
  const client = new TenantPrismaClient();
  try {
    const c = new FoundationController(client, {} as never, {} as never);
    await expect(
      runWithTenantScope([b.p], () => c.lodging(b.finance, a.p, { ...a.q, download: true })),
    ).rejects.toMatchObject({ status: 403 });
    const rows = await db.auditLog.findMany({
      where: { actorId: b.finance.id, action: 'lodging.report.export.denied' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      propertyId: b.p,
      targetId: a.p,
      actorId: b.finance.id,
      after: null,
      before: null,
    });
  } finally {
    await client.$disconnect();
  }
});
it('R10 refuses a restricted report export and records a redacted denial outside the rollback', async () => {
  const a = await reportingFixture(),
    other = await reportingFixture();
  const controller = new FoundationController(db, {} as never, {} as never);
  const download = { ...a.q, download: true };
  await expect(controller.lodging(a.finance, a.p, download)).rejects.toMatchObject({
    status: 403,
  });
  await expect(controller.lodging(a.finance, a.p, a.q)).rejects.toMatchObject({ status: 403 });
  const rows = await db.auditLog.findMany({
    where: { propertyId: a.p, action: 'lodging.report.export.denied' },
  });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    actorId: a.finance.id,
    actorType: 'staff',
    targetType: 'RestrictedExport',
    targetId: null,
    reason: 'Access denied',
    before: null,
    after: null,
  });
  expect(
    await db.auditLog.count({
      where: { propertyId: other.p, action: 'lodging.report.export.denied' },
    }),
  ).toBe(0);
  expect((await controller.lodging(a.owner, a.p, download)).csv).toContain('Occupancy');
  expect(
    await db.auditLog.count({ where: { propertyId: a.p, action: 'lodging.report.export.denied' } }),
  ).toBe(1);
});

it('lodging reports: isolates summary export, checks live grants, limits dates and logs downloads', async () => {
  const { p, owner, finance, report, q, today } = await reportingFixture();
  const download = { ...q, download: true };
  await expect(report(finance)).rejects.toThrow();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${finance.assignment},${p},${finance.id},${finance.roles[0].role},array['report.view'])`;
  expect((await report(finance)).csv).toBeUndefined();
  await expect(report(finance, download)).rejects.toThrow();
  await expect(report(owner, download, true)).rejects.toThrow();
  await expect(report(owner, { ...q, from: dayOffset(today, -366) })).rejects.toThrow();
  await db.$executeRaw`update staff_page_grants set tasks=array['report.view','report.export'] where assignment_id=${finance.assignment}`;
  expect((await report(finance, download)).csv).toContain('Occupancy');
  expect(
    await db.auditLog.count({ where: { propertyId: p, action: 'lodging.report.export' } }),
  ).toBe(1);
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${finance.assignment}`;
  await expect(report(finance)).rejects.toThrow();
});
it('lodging reports: previous 24 hours and written notice are masked and never disclose attachments', async () => {
  const { p, owner, room, finance, configure, today, report } = await reportingFixture();
  const previous = { mode: 'previous', download: false };
  await expect(report(owner, previous)).rejects.toThrow();
  await configure('register-reports', {
    ...registerDefaults['register-reports'],
    enabled: true,
    allowNotice: true,
  });
  const id = uuid();
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,contact_ref)
 values(${p},${id},${room},'SECRET',${today}::date,${today}::date+1,'TEST',4500000,'Confirmed','PRIVATE')`;
  for (const h of [2, 25])
    await db.$executeRaw`insert into guest_register(property_id,id,booking,guest_id,room,role,registration_version,sealed,name_key,charge_digest,creator,arrived,retain_until)
 values(${p},${uuid()},${id},${uuid()},${room},'Companion',1,'PRIVATE','PRIVATE','SECRET',${owner.id},now()-${h}::int*interval '1 hour',now()+interval '1 day')`;
  await expect(report(finance, previous)).rejects.toThrow();
  const r = await report(owner, previous);
  expect(r.sections[0].rows).toHaveLength(1);
  expect(JSON.stringify(r)).not.toMatch(/SECRET|PRIVATE|attachment/);
  const notice = {
    mode: 'notice',
    download: false,
    start: dayOffset(today, -2) + 'T00:00',
    end: today + 'T00:00',
    reference: 'NOTICE-01',
  };
  expect((await report(owner, notice)).sections[0].rows.length).toBeGreaterThan(0);
  expect(reportQuery.safeParse({ ...notice, reference: '' }).success).toBe(false);
  expect(reportQuery.safeParse({ ...notice, download: true }).success).toBe(false);
  expect(
    await db.auditLog.count({ where: { propertyId: p, action: 'lodging.report.prepare' } }),
  ).toBe(2);
});

it('lodging reports: Hotel View respects the owner switch and drills into masked exceptions and debt age', async () => {
  const { p, owner, finance, room, report, today, configure, settings } = await reportingFixture();
  const { drill } = await import('../hotel-view/dashboard.js');
  const view = (who: typeof owner) =>
    drill(db, { ...who, device: uuid() }, p, 'rooms', { from: today, to: today });
  const control = async (kind: string, code: string, data: Data) =>
    db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},${kind},${code},${JSON.stringify(data)}::jsonb,${owner.id})`;
  await control('TradeBill', 'PRIVATE', {
    booking: 'SECRET',
    party: 'PRIVATE',
    issued: dayOffset(today, -55),
    day: dayOffset(today, -31),
    total: '600',
    side: 'Receivable',
  });
  await control('ApplyBill', 'payment', { invoice: 'PRIVATE', applied: today, total: '100' });
  await control('RoomBlock', room, { condition: 'Maintenance' });
  await control('ReceptionDrawer', 'QA', {
    closed: new Date().toISOString(),
    difference: 'Yes',
    cashVariance: '-12300',
  });
  await db.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version,updated) values(${p},${room},${owner.id},'Cleaned',1,now()-interval '2 hours')`;
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,expires)
 values(${p},${uuid()},${room},'SECRET',${today}::date,${today}::date+1,'TEST',4500000,'Held',now()+interval '20 minutes')`;
  const r = await report(owner);
  const rows = r.sections.flatMap((s) => s.rows);
  const value = (title: string) => rows.find((x) => x.title === title)?.note;
  for (const key of ['Late inspections', 'Blocked rooms', 'Expiring holds', 'Shifts with variance'])
    expect(value(key)).toBe('1');
  expect(value('31–60 days')).toContain('500.00');
  expect(value('cash variance')).toContain('123.00');
  await expect(view(finance)).rejects.toThrow();
  const result = await view(owner);
  expect(JSON.stringify(result.rows)).not.toMatch(/PRIVATE|SECRET/);
  expect(result.rows.some((x) => x.title.includes('Expiring hold'))).toBe(true);
  await configure('reports', { ...settings, hotelView: false }, 1);
  expect((await view(owner)).rows.some((x) => x.title.includes('Expiring hold'))).toBe(false);
});
it('lodging reports: flag unposted nights and calculate net of fees and tax under the chosen settings', async () => {
  const { owner, p, room, settings, report, configure, today } = await reportingFixture();
  const id = uuid();
  const price = {
    total: 5000000,
    lines: [{ date: today, total: 5000000, tax: 300000, fee: 200000 }],
  };
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,price_snapshot)
 values(${p},${id},${room},'QA',${today}::date,${today}::date+1,'TEST',5000000,'Confirmed',${JSON.stringify(price)}::jsonb)`;
  await db.roomStay.create({
    data: { id, roomId: room, folioRef: 'QA', source: 'desk_pilot', guestNameDigest: 'QA' },
  });
  const before = await report(owner);
  expect(before.title).toContain('Provisional');
  expect(before.summary[3].note).toBe('—');
  await db.$executeRaw`insert into folio_entries(property_id,booking,kind,amount,currency,source,actor,service_day,stay) values(${p},${id},'lodging',5000000,'NGN','qa',${owner.id},${today}::date,${id})`;
  expect((await report(owner)).summary[2].note).toContain('45,000.00');
  await configure('reports', { ...settings, includeTax: true, includeFees: true }, 1);
  expect((await report(owner)).summary[2].note).toContain('50,000.00');
  await expect(report((await fixture()).owner)).rejects.toThrow();
});

import { exportContinuity } from './pilot-continuity.js';
async function cutoverFixture() {
  const f = await fixture();
  const { registerConfig } = await import('../admin/guest-register.js');
  const { owner, p } = f;
  const run = <T>(user: typeof owner, fn: (c: Awaited<ReturnType<typeof context>>) => Promise<T>) =>
    db.$transaction(async (tx) => {
      await lock(tx, p);
      return fn(await context(tx, p, user));
    });
  const change = (revision: number, writer: string, user = owner) =>
    run(user, (c) =>
      registerConfig(c, 'continuity', {
        revision,
        reason: 'Approval-QA',
        value: { writer, reconciliation: 'BAL-01', fallbackOwner: owner.id },
      }),
    );
  const download = (revision: number, user = owner) =>
    run(user, (c) => exportContinuity(c, revision));
  return { ...f, change, download };
}
it('pilot continuity: requires pause, restricted export, reconciliation and prevents overlapping writers', async () => {
  const { change, download, room, p, admin, owner, today } = await cutoverFixture();
  const legacy = () =>
    db.roomStay.create({
      data: {
        roomId: room,
        source: 'local_ledger',
        guestNameDigest: 'PRIVATE',
        folioRef: 'CONFIDENTIAL',
      },
    });
  const book = () =>
    db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state) values(${p},${uuid()},${room},'BOOK',${today}::date,${today}::date+1,'QA',120000,'Confirmed')`;
  await expect(change(0, 'reception')).rejects.toThrow();
  await expect(change(0, 'paused', admin)).rejects.toThrow();
  await change(0, 'paused');
  await expect(legacy()).rejects.toThrow();
  await expect(book()).rejects.toThrow();
  await expect(change(1, 'reception')).rejects.toThrow();
  await expect(download(1, admin)).rejects.toThrow();
  expect((await download(1)).mapping).toHaveLength(1);
  await change(1, 'reception');
  await expect(legacy()).rejects.toThrow();
  await book();
  await expect(download(1)).rejects.toThrow();
  await change(2, 'paused');
  const report = await download(3);
  expect(report.changes).toMatchObject([
    { revision: 2, entity: 'hotel_bookings', operation: 'INSERT' },
  ]);
  expect(JSON.stringify(report)).not.toContain('BOOK');
  await expect(change(2, 'fallback')).rejects.toThrow();
  await change(3, 'fallback');
  await expect(
    db.$executeRaw`update hotel_bookings set nightly=10 where property_id=${p}`,
  ).rejects.toThrow();
  await legacy();
  await change(4, 'paused');
  const end = await download(5);
  expect(JSON.stringify(end)).toContain('Unknown departure');
  expect(JSON.stringify(end)).toContain('Verify identity');
  expect(JSON.stringify(end)).not.toMatch(/PRIVATE|CONFIDENTIAL/);
  await expect(change(5, 'reception')).rejects.toThrow();
  expect(
    await db.auditLog.count({
      where: { propertyId: p, actorId: owner.id, action: 'pilot.export' },
    }),
  ).toBe(3);
  await expect(db.$executeRaw`delete from pilot_changes where property_id=${p}`).rejects.toThrow();
});
it('pilot continuity: preserves scoped registration links and approved versions only, detects kobo drift and duplicate backfills', async () => {
  const { p, owner, room, today, download, change } = await cutoverFixture();
  const booking = uuid(),
    entry = uuid();
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,deposit) values(${p},${booking},${room},'QA',${today}::date,${today}::date+1,'QA',500000,'Confirmed',123456)`;
  await db.$executeRaw`insert into guest_register(property_id,id,booking,guest_id,room,role,registration_version,sealed,name_key,charge_digest,creator,retain_until) values(${p},${entry},${booking},${uuid()},${room},'Lead',1,'SECRET','SECRET','SECRET',${owner.id},now()+interval '2 days')`;
  for (const v of [1, 2])
    await db.$executeRaw`insert into guest_papers(property_id,entry,version,entry_version,sealed,digest,author,reviewer,reviewed,accepted,retain_until) values(${p},${entry},${v},1,'SECRET',${'PRIVATE' + v},${owner.id},${owner.id},now(),${v === 1},now()+interval '2 days')`;
  await change(0, 'paused');
  const first = await download(1);
  expect(first.totals).toContainEqual({
    kind: 'advance',
    records: 1,
    kobo: '123456',
    exceptions: 1,
  });
  expect(first.mapping.filter((x) => (x as Data).kind === 'approved form')).toMatchObject([
    { parent_id: entry },
  ]);
  expect(JSON.stringify(first)).not.toMatch(/SECRET|PRIVATE/);
  expect(await db.$queryRaw`select pilot_backfill(${p},1)::int n`).toEqual([{ n: 0 }]);
  expect(await download(1)).toEqual(first);
  const other = await cutoverFixture();
  await other.change(0, 'paused');
  expect(JSON.stringify(await other.download(1))).not.toContain(booking);
  await expect(change(1, 'reception')).rejects.toThrow();
});

it('pilot continuity: serialises competing switches and rolls back capture with its source write', async () => {
  const { p, change, download, room, today } = await cutoverFixture();
  await change(0, 'paused');
  await download(1);
  const outcomes = await Promise.allSettled([change(1, 'reception'), change(1, 'reception')]);
  expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  await expect(
    db.$transaction(async (tx) => {
      await tx.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state) values(${p},${uuid()},${room},'Rollback',${today}::date,${today}::date+1,'TEST',500000,'Confirmed')`;
      throw new Error('cancelled after writing');
    }),
  ).rejects.toThrow('cancelled after writing');
  await change(2, 'paused');
  expect((await download(3)).changes).toEqual([]);
  await change(3, 'paused');
  await expect(change(4, 'fallback')).rejects.toThrow();
  await download(4);
  await change(4, 'fallback');
});

import * as web from './direct.js';
async function webHotel(percent = 50) {
  const { p, admin, room, post, today, desk, finance } = await fixture();
  await post(admin, 'RoomType', { room, type: 'DLX', capacity: '2' });
  await seedApproved(p, room);
  await post(admin, 'Rate', {
    code: 'FLEX',
    type: 'DLX',
    start: today,
    end: dayOffset(today, 30),
    nightly: '20000',
  });
  const query = {
    start: dayOffset(today, 3),
    end: dayOffset(today, 5),
    guests: 2,
    category: 'DLX',
  };
  const search = () => db.$transaction(async (tx) => web.search(await web.site(tx, p), query));
  await expect(search()).rejects.toThrow();
  await db.$executeRaw`insert into pilot_writers(property_id,mode) values(${p},'reception') on conflict(property_id) do update set mode='reception'`;
  const config = {
    enabled: true,
    publicPlans: 'FLEX',
    publicRooms: '21',
    webMinutes: 15,
    poolLimit: 1,
    webDeposit: percent,
    emailNotices: true,
    cancellationText: 'Cancellation policy',
    privacyText: 'Privacy notice',
  };
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'GuestPolicy','direct-booking',${JSON.stringify({ json: JSON.stringify(config) })}::jsonb,${admin.id})`;
  const [offer] = await search();
  expect(offer.price.total).toBe(4000000);
  expect(offer.deposit).toBe(40000 * percent);
  const q = web.order.parse({
    ...query,
    offer: offer.offer,
    until: offer.until,
    secret: 'a'.repeat(64),
    name: 'Test Guest',
    email: 'guest@example.invalid',
    accepted: true,
  });
  const hold = (data = q) => db.$transaction((tx) => web.reserve(tx, p, data, () => 'encrypted'));
  const readWeb = () => web.status(db, p, q.secret);
  return { p, admin, finance, room, desk, post, hold, q, readWeb, search };
}
it('direct web rechecks terms, rejects stale access and confirms one verified advance under replay', async () => {
  const { p, hold, q, readWeb, search } = await webHotel();
  await expect(hold({ ...q, until: 0 })).rejects.toThrow();
  await expect(hold({ ...q, guests: 1 })).rejects.toThrow();
  await Promise.all([hold(), hold()]);
  await expect(hold({ ...q, name: 'Another Guest' })).rejects.toThrow();
  await expect(web.status(db, p, 'b'.repeat(64))).rejects.toThrow();
  await expect(web.status(db, uuid(), q.secret)).rejects.toThrow();
  expect(await search()).toEqual([]);
  const { ref, due } = await web.attempt(db, p, q.secret);
  const verify = (reference = ref) =>
    db.$transaction((tx) =>
      web.settle(tx, p, ref, {
        reference,
        id: ref,
        amount: due,
        status: 'success',
        currency: 'NGN',
        channel: 'card',
        paid_at: new Date().toISOString(),
      }),
    );
  await expect(verify('other')).rejects.toThrow();
  expect((await readWeb()).state).toBe('Held');
  await Promise.all([verify(), verify()]);
  expect(await readWeb()).toMatchObject({ state: 'Confirmed', payment: 'Paid', paid: due });
  expect(await db.$queryRaw`select kind from folio_entries where property_id=${p}`).toEqual([
    { kind: 'advance' },
  ]);
  expect(
    await db.$queryRaw`select kind from direct_messages where property_id=${p} order by kind`,
  ).toEqual([{ kind: 'Confirmation' }, { kind: 'Receipt' }, { kind: 'Reminder' }]);
});
it.each(['expired', 'mismatch'])(
  'direct web routes %s funds to review without a credit',
  async (mode) => {
    const { p, hold, q, readWeb, search } = await webHotel();
    await hold();
    const { ref, due } = await web.attempt(db, p, q.secret);
    if (mode === 'expired')
      await db.$executeRaw`update hotel_bookings set expires=now()-interval '1 minute' where property_id=${p}`;
    await db.$transaction((tx) =>
      web.settle(tx, p, ref, {
        reference: ref,
        id: ref,
        amount: mode === 'expired' ? due : 1,
        status: 'success',
        currency: 'NGN',
        channel: 'card',
        paid_at: new Date().toISOString(),
      }),
    );
    expect(await readWeb()).toMatchObject({ payment: 'Review', paid: 0 });
    expect(await db.$queryRaw`select kind from folio_entries where property_id=${p}`).toEqual([]);
    if (mode === 'expired') expect(await search()).toHaveLength(1);
  },
);
it('direct web and the desk cannot both claim the last room', async () => {
  const { q, p, room, hold, post, desk } = await webHotel(0);
  const results = await Promise.allSettled([
    hold(),
    post(desk, 'Hold', {
      room,
      plan: 'FLEX',
      guests: '2',
      reference: 'DESK',
      minutes: '15',
      start: q.start,
      end: q.end,
    }),
  ]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(
    await db.$queryRaw`select count(distinct booking)::int n from hotel_nights where property_id=${p}`,
  ).toEqual([{ n: 1 }]);
});

import { DirectController } from './direct.controller.js';
it('direct web at-hotel confirmation sends no payment and tracks failed delivery, amendments and cancellation', async () => {
  const { p, hold, readWeb } = await webHotel(0);
  await hold();
  expect(await readWeb()).toMatchObject({ state: 'Confirmed', payment: 'At hotel', paid: 0 });
  const controller = new DirectController(db, {} as never, {} as never, new ConfigService());
  await db.$executeRaw`update hotel_bookings set revision=revision+1 where property_id=${p}`;
  const [m] = await db.$queryRaw<
    { property_id: string; booking: string; kind: string; revision: number; attempts: number }[]
  >`update direct_messages set state='Sending',attempts=3 where property_id=${p} and kind='Amendment' returning *`;
  await controller.deliver(m);
  expect(
    await db.$queryRaw`select state from direct_messages where property_id=${p} and kind='Amendment'`,
  ).toEqual([{ state: 'Failed' }]);
  await db.$executeRaw`update hotel_bookings set state='Cancelled',revision=revision+1 where property_id=${p}`;
  expect(
    await db.$queryRaw`select kind from direct_messages where property_id=${p} and state='Queued' and kind in ('Cancellation','Reminder')`,
  ).toEqual([{ kind: 'Cancellation' }]);
});
it('direct web initializes checkout once, supplies server amount and rejects staff confirmation while pending', async () => {
  const { p, q, desk, post } = await webHotel();
  const config = new ConfigService();
  const calls: unknown[] = [];
  const gw = {
    call: async (path: string, body: { reference: string }) => {
      calls.push({ path, body });
      return {
        reference: body.reference,
        authorization_url: 'https://checkout.paystack.com/example',
      };
    },
  };
  const controller = new DirectController(
    db,
    new PhoneEncryptionService(config),
    { folioGateway: async () => gw } as never,
    config,
  );
  await controller.reserve(p, q);
  const [b] = await db.$queryRaw<
    { id: string }[]
  >`select id from hotel_bookings where property_id=${p}`;
  await expect(post(desk, 'Confirm', { booking: b.id })).rejects.toThrow(/website deposit/);
  const key = { secret: q.secret };
  await controller.pay(p, key);
  expect(await controller.pay(p, key)).toEqual({ url: 'https://checkout.paystack.com/example' });
  expect(calls).toEqual([
    {
      path: 'transaction/initialize',
      body: {
        amount: 2000000,
        currency: 'NGN',
        reference: expect.stringMatching(/^HQW-/),
        email: q.email,
      },
    },
  ]);
  expect((await controller.status(p, key)).payment).toBe('Pending');
});

it('assigns reconciliation issues to active staff and independently approves evidence', async () => {
  const { worker, finance, admin, post, get, today } = await fixture();
  const data = {
    reference: 'CaseA',
    day: today,
    caseOwner: worker.id,
    deadline: today,
    evidence: 'Till mismatch',
  };
  await expect(post(worker, 'CloseIssue', data)).rejects.toMatchObject({ status: 403 });
  await expect(post(finance, 'CloseIssue', { ...data, caseOwner: uuid() })).rejects.toThrow();
  await post(finance, 'CloseIssue', data);
  await expect(post(finance, 'CloseIssue', data)).rejects.toThrow();
  const ticket = await post(finance, 'ResolveIssue', {
    caseCode: 'casea',
    evidence: 'Retested OK',
  });
  await expect(post(finance, 'Approve', { ticket })).rejects.toThrow();
  await post(admin, 'Approve', { ticket });
  expect((await get(finance)).controls.find((x) => x.kind === 'CloseIssue')?.data.state).toBe(
    'Closed',
  );
});

import { createHmac } from 'node:crypto';
import { ChannelController } from './channel.controller.js';
import { channel, receive, processEvent, type Event } from './channel.js';
import { publish } from './channel-feed.js';
async function partnerHotel() {
  const h = await webHotel(),
    { p, q, desk } = h;
  const crypto = new PhoneEncryptionService(new ConfigService());
  const ctl = new ChannelController(db, crypto);
  const secret = uuid();
  const settings = {
    enabled: true,
    partnerCode: 'TEST',
    partnerHotel: 'LAB',
    reviewOwner: desk.id,
    channelMap: 'DOUBLE|BAR|DLX|FLEX|exclusive|21',
    feedDays: 7,
    refreshMinutes: 2,
    maxAttempts: 2,
  };
  await db.$executeRaw`insert into channel_keys(property_id,envelope) values(${p},${crypto.encrypt(secret)})`;
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'GuestPolicy','external-bookings',${JSON.stringify({ json: JSON.stringify(settings) })}::jsonb,${desk.id})`;
  const first = {
    action: 'create',
    event: 'e1',
    external: 'X1',
    revision: 1,
    guest: 'opaque1',
    category: 'DOUBLE',
    rate: 'BAR',
    guests: 2,
    currency: 'NGN',
    arrival: q.start,
    departure: q.end,
    total: 4000000,
  } as const;
  const amend = {
    ...first,
    event: 'e2',
    revision: 2,
    action: 'amend',
    departure: dayOffset(q.end, 1),
    total: 6000000,
  } as const;
  const cancel = {
    action: 'cancel',
    event: 'e3',
    revision: 3,
    external: 'X1',
    guest: 'opaque1',
  } as const;
  const send = (
    data: unknown,
    opts = { secret, stamp: Math.floor(Date.now() / 1000), hotel: 'LAB' },
  ) => {
    const body = { partner: 'TEST', hotel: opts.hotel, data },
      rawBody = Buffer.from(JSON.stringify(body));
    const signature = createHmac('sha256', opts.secret)
      .update(p + '\n' + opts.stamp + '\n')
      .update(rawBody)
      .digest('hex');
    return ctl.exchange(p, { body, rawBody } as never, String(opts.stamp), signature);
  };
  const nights = () =>
    db.$queryRaw`select count(*)::int nights,count(distinct booking)::int claims from hotel_nights where property_id=${p}`;
  const process = (e: Event) => db.$transaction((tx) => processEvent(tx, p, 'TEST/LAB', e.event));
  return { ...h, secret, ctl, first, amend, cancel, send, nights, process };
}
it('F10 authenticates exact messages and persists a recoverable event before applying', async () => {
  const { send, secret, p, first, nights, process } = await partnerHotel();
  const good = { secret, stamp: Math.floor(Date.now() / 1000), hotel: 'LAB' };
  for (const options of [
    { ...good, secret: 'other' },
    { ...good, hotel: 'other' },
    { ...good, stamp: 1 },
  ])
    await expect(send(first, options)).rejects.toMatchObject({ status: 403 });
  await expect(send({ ...first, currency: 'USD' })).rejects.toMatchObject({ status: 400 });
  expect(await db.$queryRaw`select event from channel_inbox where property_id=${p}`).toEqual([]);
  await db.$transaction(async (tx) => receive(await channel(tx, p), first));
  expect(await nights()).toEqual([{ nights: 0, claims: 0 }]);
  expect(await process(first)).toBe('Applied');
  expect(await nights()).toEqual([{ nights: 2, claims: 1 }]);
});
it('F10 recovers a gap and applies one amendment and one cancellation under retries', async () => {
  const { first, amend, cancel, send, nights, process } = await partnerHotel();
  expect(await send(amend)).toMatchObject({ state: 'Waiting' });
  await Promise.all([send(first), send(first)]);
  expect(await process(amend)).toBe('Applied');
  expect(await send({ ...first, event: 'late' })).toMatchObject({ state: 'Duplicate' });
  expect(await nights()).toEqual([{ nights: 3, claims: 1 }]);
  expect(await send({ ...amend, event: 'other', total: 10 })).toMatchObject({
    state: 'Revision conflict',
  });
  expect(await send({ ...first, total: 15 })).toMatchObject({ state: 'Conflict' });
  await Promise.all([send(cancel), send(cancel)]);
  expect(await nights()).toEqual([{ nights: 0, claims: 0 }]);
});
it('F10 a competing walk-in, duplicate notices and a delayed revision leave only one claim', async () => {
  const { p, room, desk, post, q, send, first, amend, nights } = await partnerHotel();
  await send(amend);
  const results = await Promise.allSettled([
    send(first),
    send(first),
    post(desk, 'Hold', {
      room,
      plan: 'FLEX',
      guests: '2',
      reference: 'DESK',
      minutes: '15',
      start: q.start,
      end: q.end,
      bookingSource: 'Walk-in',
      contactRef: 'DeskA',
      termsRef: 'TermsA',
    }),
  ]);
  expect(results[0].status).toBe('fulfilled');
  expect(results[1].status).toBe('fulfilled');
  expect(await nights()).toEqual([{ nights: 2, claims: 1 }]);
  const [b] = await db.$queryRaw<
    { source: string }[]
  >`select source from hotel_bookings where property_id=${p}`;
  expect(['Third party', 'Walk-in']).toContain(b.source);
  if (b.source === 'Walk-in')
    expect(results[0]).toMatchObject({ value: { state: 'No capacity or price mismatch' } });
});
it('F10 guest, quote and local changes do not displace the accepted claim', async () => {
  const { p, send, first, amend, nights } = await partnerHotel();
  await send(first);
  expect(await send({ ...amend, guest: 'another' })).toMatchObject({ state: 'Guest mismatch' });
  expect(await send({ ...amend, event: 'bad', total: 1 })).toMatchObject({
    state: 'No capacity or price mismatch',
  });
  await db.$executeRaw`update hotel_bookings set revision=revision+1 where property_id=${p}`;
  expect(await send({ ...amend, event: 'changed' })).toMatchObject({
    state: 'Local reservation changed',
  });
  expect(await nights()).toEqual([{ nights: 2, claims: 1 }]);
});
it('F10 publishes only committed inventory, acknowledges one version and bounds retries', async () => {
  const { p, send, first } = await partnerHotel();
  const refresh = () => db.$transaction((tx) => publish(tx, p));
  const pull = () => send({ action: 'pull' });
  await expect(
    db.$transaction(async (tx) => {
      await publish(tx, p);
      throw Error('rollback');
    }),
  ).rejects.toThrow('rollback');
  expect(await pull()).toEqual({ stop: true });
  await refresh();
  const response = await pull();
  expect(response).toMatchObject({
    snapshot: {
      rows: expect.arrayContaining([expect.objectContaining({ available: 1, nightly: 2000000 })]),
    },
  });
  const sequence = (response as { sequence: string }).sequence;
  expect(await send({ action: 'ack', sequence })).toEqual({ acknowledged: sequence });
  await send(first);
  await db.$executeRaw`update channel_feed set created=now()-interval '5 minutes' where property_id=${p}`;
  await refresh();
  await expect(send({ action: 'ack', sequence })).rejects.toThrow();
  expect(await pull()).toMatchObject({
    snapshot: {
      rows: expect.arrayContaining([
        expect.objectContaining({ date: first.arrival, available: 0 }),
      ]),
    },
  });
  for (let i = 0; i < 2; i++) {
    await db.$executeRaw`update channel_feed set due=now() where property_id=${p}`;
    const v = await pull();
    if (i === 1) expect(v).toEqual({ stop: true });
  }
  expect(await db.$queryRaw`select reason from channel_issues where property_id=${p}`).toHaveLength(
    1,
  );
});
it('F10 reconciles by service date and category without posting orphaned funds', async () => {
  const { p, send, first, desk } = await partnerHotel();
  const report = {
    action: 'compare',
    date: first.arrival,
    category: 'DOUBLE',
    rate: 'BAR',
    nightly: 2000000,
    available: 1,
    bookings: [],
    payments: [],
  };
  expect(await send(report)).toEqual({ differences: 0 });
  await send(first);
  const unmatched = { ...report, payments: [{ reference: 'P1', external: 'orphan', kobo: 15000 }] };
  for (let i = 0; i < 2; i++) expect(await send(unmatched)).toEqual({ differences: 3 });
  expect(await db.$queryRaw`select owner_id from channel_issues where property_id=${p}`).toEqual(
    Array(3).fill({ owner_id: desk.id }),
  );
  expect(await db.$queryRaw`select id from folio_entries where property_id=${p}`).toEqual([]);
});

it('F10 channel configuration restricts key rotation and records independent exception actions', async () => {
  const { ReceptionWorkspaceController } = await import('../admin/reception-workspace.js');
  const { owner, p, desk, worker } = await fixture();
  const crypto = new PhoneEncryptionService(new ConfigService());
  const controller = new ReceptionWorkspaceController(
    db,
    { verifyStepUp: (s: string) => s === 'fresh' } as never,
    crypto,
  );
  const rotate = { action: 'rotate', version: 0, reason: 'Approval A' } as const;
  expect(() => controller.channelReview(owner, p, rotate)).toThrow(/Forbidden|Verify/);
  await expect(controller.channelReview(desk, p, rotate, 'fresh')).rejects.toMatchObject({
    status: 403,
  });
  const settings = await controller.registrationPolicy(owner, p, 'external-bookings');
  expect(settings.value.enabled).toBe(false);
  await controller.registerPolicy(
    owner,
    p,
    'external-bookings',
    {
      revision: 0,
      value: { ...settings.value, partnerCode: 'TEST', partnerHotel: 'LAB' },
      reason: 'Policy-A',
    },
    'fresh',
  );
  const key = await controller.channelReview(owner, p, rotate, 'fresh');
  expect(key.secret?.length).toBeGreaterThan(32);
  await expect(controller.channelReview(owner, p, rotate, 'fresh')).rejects.toThrow();
  const [stored] = await db.$queryRaw<
    { envelope: string }[]
  >`select envelope from channel_keys where property_id=${p}`;
  expect(crypto.decrypt(stored.envelope)).toBe(key.secret);
  expect(
    JSON.stringify(await controller.registrationPolicy(owner, p, 'external-bookings')),
  ).not.toContain(key.secret);
  const id = uuid();
  await db.$executeRaw`insert into channel_issues(property_id,provider,id,reason,subject,owner_id) values(${p},'TEST/LAB',${id},'Unmatched payment','QA',${desk.id})`;
  await controller.channelReview(
    owner,
    p,
    { action: 'assign', reason: 'Duty transfer', owner: worker.id, id },
    'fresh',
  );
  await controller.channelReview(owner, p, { action: 'close', reason: 'Checked QA', id }, 'fresh');
  expect(
    await db.$queryRaw`select owner_id,resolution from channel_issues where property_id=${p}`,
  ).toEqual([{ owner_id: worker.id, resolution: 'Checked QA' }]);
  expect(await db.auditLog.count({ where: { propertyId: p, targetType: 'ChannelReview' } })).toBe(
    3,
  );
});
it('F10 a paused writer never accepts a new allocation or exposes inventory', async () => {
  const { p, first, send, nights } = await partnerHotel();
  await db.$executeRaw`update pilot_writers set mode='paused' where property_id=${p}`;
  expect(await send(first)).toMatchObject({ state: 'Writer paused' });
  expect(await send({ action: 'pull' })).toEqual({ stop: true });
  expect(await nights()).toEqual([{ claims: 0, nights: 0 }]);
});

it('P09-17 matches an approved deposit, blocks a paid cancellation and republishes the refunded room', async () => {
  const { p, admin, finance, post, send, first, amend, cancel, nights } = await partnerHotel();
  const availability = async (available: number) => {
    await db.$executeRaw`update channel_feed set created=now()-interval '5 minutes' where property_id=${p}`;
    await db.$transaction((tx) => publish(tx, p));
    const feed = await send({ action: 'pull' });
    expect(feed).toMatchObject({
      snapshot: {
        rows: expect.arrayContaining([expect.objectContaining({ date: first.arrival, available })]),
      },
    });
    await send({ action: 'ack', sequence: (feed as { sequence: string }).sequence });
  };
  await availability(1);
  expect(await send(first)).toMatchObject({ state: 'Applied' });
  expect(await send(amend)).toMatchObject({ state: 'Applied' });
  expect(await nights()).toEqual([{ nights: 3, claims: 1 }]);
  await availability(0);
  const [{ booking }] = await db.$queryRaw<
    { booking: string }[]
  >`select booking from channel_links where property_id=${p}`;
  const ref = uuid();
  const ticket = await post(finance, 'Deposit', {
    booking,
    direction: 'Receipt',
    total: '20000',
    account: 'Bank',
    reference: ref,
  });
  expect(await send(cancel)).toMatchObject({ state: 'Review payment or offline allocation' });
  await post(admin, 'Approve', { ticket });
  expect(await send({ ...cancel, event: 'paid' })).toMatchObject({
    state: 'Review payment or offline allocation',
  });
  const report = {
    action: 'compare',
    date: first.arrival,
    category: first.category,
    rate: first.rate,
    available: 0,
    nightly: null,
    bookings: [first.external],
    payments: [{ reference: ref, external: first.external, kobo: 2000000 }],
  };
  expect(await send(report)).toEqual({ differences: 0 });
  expect(await send({ ...report, payments: [] })).toEqual({ differences: 1 });
  const refund = await post(finance, 'Deposit', {
    booking,
    direction: 'Refund',
    total: '20000',
    account: 'Bank',
    reference: uuid(),
  });
  await post(admin, 'Approve', { ticket: refund });
  expect(await send({ ...cancel, event: 'cleared' })).toMatchObject({ state: 'Applied' });
  expect(await nights()).toEqual([{ nights: 0, claims: 0 }]);
  await availability(1);
  expect(
    await send({ ...report, available: 1, nightly: 2000000, bookings: [], payments: [] }),
  ).toEqual({ differences: 0 });
});
it('P09-19 rehearses feed expiry, stop-sale, buffered revisions and reconciled restart', async () => {
  const { p, send, first, amend, cancel, nights, process } = await partnerHotel();
  const refresh = () => db.$transaction((tx) => publish(tx, p));
  await refresh();
  const feed = (await send({ action: 'pull' })) as { sequence: string };
  expect(await send(first)).toMatchObject({ state: 'Applied' });
  await db.$executeRaw`update channel_feed set created=now()-interval '5 minutes' where property_id=${p}`;
  expect(await send({ action: 'pull' })).toEqual({ stop: true });
  await expect(send({ action: 'ack', sequence: feed.sequence })).rejects.toThrow();
  await refresh();
  expect(
    await db.$queryRaw`select state from channel_feed where property_id=${p} and seq=${feed.sequence}::bigint`,
  ).toEqual([{ state: 'Failed' }]);
  const enable = async (on: boolean) =>
    db.$executeRaw`update hotel_controls set data=jsonb_build_object('json',jsonb_set((data->>'json')::jsonb,'{enabled}',to_jsonb(${on}::boolean))::text),revision=revision+1 where property_id=${p} and code='external-bookings'`;
  await enable(false);
  for (const data of [cancel, amend, { ...first, external: 'X2', event: 'stop' }])
    expect(await send(data)).toEqual({ stop: true });
  expect(await nights()).toEqual([{ nights: 2, claims: 1 }]);
  expect(await db.$queryRaw`select event from channel_inbox where property_id=${p}`).toEqual([
    { event: 'e1' },
  ]);
  // The partner holds sales closed while buffered changes are reconciled.
  await enable(true);
  expect(await send({ action: 'pull' })).toEqual({ stop: true });
  expect(await send(cancel)).toMatchObject({ state: 'Waiting' });
  expect(await send(amend)).toMatchObject({ state: 'Applied' });
  expect(await process(cancel)).toBe('Applied');
  expect(await send(cancel)).toMatchObject({ state: 'Applied' });
  expect(await nights()).toEqual([{ nights: 0, claims: 0 }]);
  expect(
    await send({
      action: 'compare',
      date: first.arrival,
      category: first.category,
      rate: first.rate,
      available: 1,
      nightly: 2000000,
      bookings: [],
      payments: [],
    }),
  ).toEqual({ differences: 0 });
  await refresh();
  const next = (await send({ action: 'pull' })) as { sequence: string };
  expect(BigInt(next.sequence)).toBeGreaterThan(BigInt(feed.sequence));
  expect(await send({ action: 'ack', sequence: next.sequence })).toEqual({
    acknowledged: next.sequence,
  });
});
