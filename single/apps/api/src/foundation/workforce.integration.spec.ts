import { randomUUID as uuid } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, it, expect } from 'vitest';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { workforce } from './workforce.js';
import { lock } from './finance.js';
import type { Data, Input } from './model.js';
import { forms, descriptor } from './workforce-forms.js';

const db = new PrismaClient();
afterAll(() => db.$disconnect());
it('separates employee records, approvals, previews, provider totals and self-service', async () => {
  const propertyId = uuid();
  await db.property.create({
    data: { id: propertyId, name: 'Payroll QA', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
  });
  const cipher = new PhoneEncryptionService(new ConfigService({ nodeEnv: 'test' }));
  async function member(role: string, duty?: string) {
    const assignment = uuid();
    const actor = {
      id: uuid(),
      familyId: uuid(),
      email: uuid() + '@example.invalid',
      name: role,
      propertyId,
      roles: [{ role, propertyId }],
      assignment,
    };
    await db.user.create({
      data: {
        id: actor.id,
        name: actor.name,
        email: actor.email,
        propertyId,
        roleAssignments: { create: { id: assignment, role, propertyId } },
      },
    });
    if (duty)
      await db.$executeRaw`insert into hotel_duties values(${propertyId},${assignment},${duty})`;
    return actor;
  }
  const admin = await member('group_admin'),
    manager = await member('hotel_manager'),
    a = await member('accountant', 'HR'),
    b = await member('accountant', 'HR'),
    pay = await member('accountant', 'Payroll'),
    peer = await member('accountant', 'Payroll'),
    reviewer = await member('accountant'),
    other = await member('accountant'),
    worker = await member('waiter'),
    outsider = await member('waiter');
  type User = typeof a;
  const call = (u: User, input?: Input) =>
    db.$transaction(async (tx) => {
      await lock(tx, propertyId);
      return workforce(tx, propertyId, u, cipher, input);
    });
  const create = async (u: User, kind: string, fields: Data) => {
    const id = uuid();
    await call(u, { id, kind, fields, reason: 'fixture case' });
    return id;
  };
  const approve = (u: User, id: string) => create(u, 'Approve', { id });
  const submit = async (u: User, v: User, k: string, fields: Data) => {
    const id = await create(u, k, fields);
    await approve(v, id);
    return id;
  };
  const start = '2026-01-01',
    reference = 'test evidence';
  const policy = Object.fromEntries(
    forms.Policy.keys.map((k) => [k, descriptor(k).initial ?? 'Enabled']),
  );
  await submit(admin, manager, 'Policy', {
    ...policy,
    employer: 'Test hotel',
    start,
    reference,
    pensionBase: 'Gross',
    'Group life': 'External',
  });
  for (const m of [reviewer, other])
    await submit(admin, manager, 'Grant', {
      action: 'Grant',
      duty: 'review',
      assignment: m.assignment,
      reference,
    });
  await submit(admin, manager, 'Grade', {
    code: 'G1',
    title: 'Waiter',
    start,
    floor: '70000',
    basic: '120000',
    housing: '0',
    transport: '0',
    other: '0',
    ceiling: '130000',
    reference,
  });
  const profile = {
    number: 'QA001',
    legalName: 'Sample employee',
    login: worker.id,
    department: 'Bar',
    position: 'Waiter',
    employment: 'Permanent',
    supervisor: manager.id,
    contact: 'test contact',
    residence: 'Test',
    emergency: 'Test only',
    verifiedThrough: '2027-01-01',
    reference,
  };
  await expect(create(outsider, 'Employee', profile)).rejects.toThrow();
  const employee = await create(a, 'Employee', profile);
  await expect(approve(a, employee)).rejects.toThrow();
  const approvals = await Promise.allSettled([approve(b, employee), approve(b, employee)]);
  expect(approvals.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  await expect(create(a, 'Employee', profile)).rejects.toThrow();
  await submit(a, b, 'Contract', {
    employee,
    start,
    end: '2027-01-01',
    grade: 'G1',
    allocation: '100% bar',
    outlet: 'Bar',
    reference,
  });
  const time = {
    employee,
    arrival: '2026-01-01T22:00',
    departure: '2026-01-02T06:00',
    breakMinutes: '30',
    outlet: 'Bar',
    reference,
  };
  const work = await submit(manager, a, 'Time', time);
  const period = '2026-01';
  await submit(pay, peer, 'Overtime', {
    employee,
    period,
    work,
    hourlyRate: '1000',
    minutes: '45',
    reference,
  });
  await expect(
    create(pay, 'Overtime', {
      employee,
      period,
      work,
      hourlyRate: '1000',
      minutes: '45',
      reference,
    }),
  ).rejects.toThrow();
  const poolId = await submit(pay, peer, 'Pool', {
    period,
    pool: 'Restaurant',
    amount: '7200',
    points: '36',
    reference,
  });
  await expect(
    create(pay, 'Points', { period, employee, poolId, points: '37', reference }),
  ).rejects.toThrow();
  await submit(pay, peer, 'Points', { period, employee, poolId, points: '36', reference });
  const leave = {
    employee,
    start: '2026-02-01',
    end: '2026-02-01',
    units: '1',
    leaveType: 'Annual',
    reference,
  };
  await expect(create(manager, 'Leave', leave)).rejects.toThrow();
  await submit(a, b, 'Balance', { employee, units: '1', leaveType: 'Annual', reference });
  await submit(manager, b, 'Leave', leave);
  await submit(pay, peer, 'Loan', {
    employee,
    day: '2026-01-01',
    category: 'Loan',
    value: '5000',
    reference,
  });
  await expect(
    create(pay, 'Adjustment', { employee, period, category: 'Loan', value: '5001', reference }),
  ).rejects.toThrow();
  await expect(create(manager, 'Time', { ...time, arrival: '2026-01-02T05:00' })).rejects.toThrow();
  await submit(pay, peer, 'Declaration', {
    employee,
    year: '2026',
    authority: 'Test',
    taxId: 'PRIVATEQA',
    pfa: 'Sample',
    rsa: 'TEST',
    housingElection: 'No',
    rent: '0',
    otherRelief: '0',
    reference,
  });
  const stale = await create(pay, 'Run', { period, reference: 'first draft' });
  await submit(pay, peer, 'Adjustment', {
    employee,
    period,
    category: 'Loan',
    value: '1000',
    reference,
  });
  await expect(approve(reviewer, stale)).rejects.toThrow('Inputs changed');
  const run = await create(pay, 'Run', { period: '2026-01', reference });
  await expect(approve(peer, run)).rejects.toThrow();
  await approve(reviewer, run);
  const board = await call(reviewer);
  if (!board || !('records' in board)) throw Error('Missing workspace');
  const data = board.records.find((x) => x.id === run)!.lines![0].details;
  expect(data.gross).toBe('127950.00');
  expect(data.recovery).toBe('1000.00');
  expect(data.approvedMinutes).toBe('450');
  const providerLines = ['QA001', data.gross, data.deductions, data.net, data.employerCost].join(
    ',',
  );
  await submit(reviewer, other, 'Reconcile', { run, providerLines, reference });
  const clerk = await member('accountant');
  await submit(admin, manager, 'Grant', {
    action: 'Grant',
    duty: 'treasury',
    assignment: clerk.assignment,
    reference,
  });
  await submit(clerk, reviewer, 'Bank', {
    employee,
    bank: 'Sample bank',
    lastFour: '1111',
    verifiedThrough: '2030-01-01',
    reference,
  });
  const payment = { employee, run, value: data.net, outcome: 'Cleared', reference };
  await submit(clerk, reviewer, 'Payment', {
    ...payment,
    outcome: 'Rejected',
    reference: 'rejected attempt',
  });
  await submit(clerk, reviewer, 'Payment', payment);
  await expect(create(clerk, 'Payment', { ...payment, reference: 'retry' })).rejects.toThrow();
  await expect(create(pay, 'Run', { period, reference: 'repeat' })).rejects.toThrow();
  const self = await call(worker);
  if (!self || !('personal' in self)) throw Error('Missing payslip');
  expect(self.personal).toHaveLength(1);
  expect(JSON.stringify(self)).not.toContain('PRIVATEQA');
  expect(JSON.stringify(await call(admin))).not.toContain('PRIVATEQA');
  expect(JSON.stringify(await call(outsider))).not.toContain('Sample employee');
  await expect(call({ ...worker, roles: [] })).rejects.toThrow();
  const raw =
    await db.$queryRaw`select sealed from workforce_records where property_id=${propertyId}`;
  expect(JSON.stringify(raw)).not.toContain('PRIVATEQA');
});
