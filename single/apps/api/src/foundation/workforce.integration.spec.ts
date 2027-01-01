import * as pilotMode from './payroll-pilot.js';
import { ClockBridge } from './time-bridge.js';
import { createHmac } from 'node:crypto';
import { pensionDraft } from './annual.js';
import { vi } from 'vitest';
import { PayrollDispatcher } from './pay-dispatch.js';
import { guides } from './guides.js';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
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
  const call = (u: User, input?: Input & { scan?: string }) =>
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
  await db.staffShift.create({
    data: {
      propertyId,
      userId: worker.id,
      createdBy: manager.id,
      role: 'waiter',
      origin: 'staff_login',
      startsAt: new Date(Date.now() - 26 * 3600000),
      endsAt: new Date(),
    },
  });
  await db.user.create({
    data: {
      propertyId,
      name: 'Expired invitation',
      email: uuid() + '@example.invalid',
      status: 'invited',
      credentialTokens: {
        create: { tokenHash: uuid(), purpose: 'invite', expiresAt: new Date(Date.now() - 300000) },
      },
    },
  });
  const sandbox = await member('waiter');
  await db.user.update({
    where: { id: sandbox.id },
    data: { isTestAccount: true, name: 'Exclude from HR' },
  });
  const hrView = await call(a);
  expect(hrView).toMatchObject({
    pilotOnly: true,
    sheets: expect.arrayContaining([
      expect.objectContaining({
        title: 'Account invitations · hotel local time',
        rows: [expect.objectContaining({ action: expect.stringContaining('Expired') })],
      }),
      expect.objectContaining({
        title: expect.stringContaining('Operational shift windows'),
        rows: [expect.objectContaining({ windows: '1', over24h: '1' })],
      }),
    ]),
  });
  expect(JSON.stringify(hrView)).not.toContain('Exclude from HR');
  expect(JSON.stringify(await call(worker))).not.toContain('Expired invitation');
  await expect(
    create(a, 'Employee', { ...profile, login: sandbox.id, number: 'NEW' }),
  ).rejects.toThrow();
  const sync = { employee, number: profile.number, reference };
  await expect(create(worker, 'DirectoryNumber', sync)).rejects.toThrow();
  await expect(create(a, 'DirectoryNumber', { ...sync, number: 'BAD' })).rejects.toThrow();
  const linkNumber = await create(a, 'DirectoryNumber', sync);
  await expect(approve(a, linkNumber)).rejects.toThrow();
  await expect(create(a, 'DirectoryNumber', sync)).rejects.toThrow('pending');
  expect((await db.user.findUniqueOrThrow({ where: { id: worker.id } })).employeeNumber).toBeNull();
  await db.user.update({ where: { id: outsider.id }, data: { employeeNumber: 'qa001' } });
  await expect(approve(b, linkNumber)).rejects.toThrow('different directory account');
  await db.user.update({ where: { id: outsider.id }, data: { employeeNumber: null } });
  await approve(b, linkNumber);
  expect((await db.user.findUniqueOrThrow({ where: { id: worker.id } })).employeeNumber).toBe(
    'QA001',
  );
  expect(
    await db.auditLog.count({
      where: { propertyId, action: 'staff.number.approved', targetId: worker.id },
    }),
  ).toBe(1);
  await expect(create(a, 'DirectoryNumber', sync)).rejects.toThrow();
  const exclusion = {
    login: outsider.id,
    verifiedThrough: '2099-12-31',
    outcomeNote: 'External service account',
    reference: 'Signed exception',
  };
  await expect(create(a, 'StaffExclusion', { ...exclusion, login: worker.id })).rejects.toThrow(
    'unlinked',
  );
  await expect(
    create(a, 'StaffExclusion', { ...exclusion, verifiedThrough: '2026-01-01' }),
  ).rejects.toThrow();
  const waiver = await create(a, 'StaffExclusion', exclusion);
  await expect(approve(a, waiver)).rejects.toThrow();
  await approve(b, waiver);
  const afterExclusion = await call(a);
  expect(afterExclusion).toMatchObject({
    sheets: expect.arrayContaining([
      expect.objectContaining({
        title: 'Staff migration register',
        rows: expect.arrayContaining([
          expect.objectContaining({ login: outsider.id, status: 'Excluded' }),
        ]),
      }),
    ]),
  });
  expect((await db.user.findUniqueOrThrow({ where: { id: outsider.id } })).status).toBe('active');
  await expect(create(a, 'StaffExclusion', { ...exclusion, reference: 'again' })).rejects.toThrow();
  const contacts = {
    contact: 'Test change',
    emergency: 'Test emergency',
    residence: 'Test home',
    reference,
  };
  await expect(create(outsider, 'MyContacts', contacts)).rejects.toThrow();
  const contactCorrection = await create(worker, 'MyContacts', contacts);
  await expect(create(worker, 'MyContacts', contacts)).rejects.toThrow();
  await expect(approve(worker, contactCorrection)).rejects.toThrow();
  await approve(b, contactCorrection);
  await submit(a, b, 'Contract', {
    employee,
    start,
    end: '2099-12-31',
    grade: 'G1',
    allocation: '100% bar',
    outlet: 'Bar',
    reference,
  });
  const valued = {
    employee,
    benefit: 'Meals',
    period: '2026-01',
    benefitBasis: 'Documented exemption',
    value: '850',
    reference: 'Meals evidence',
  };
  await expect(create(pay, 'BenefitValue', valued)).rejects.toThrow('enrolment');
  await submit(a, b, 'Benefit', {
    employee,
    benefit: 'Meals',
    start,
    end: '2026-12-31',
    provider: 'Training',
    reference,
  });
  const valId = await create(pay, 'BenefitValue', valued);
  await expect(approve(peer, valId)).rejects.toThrow();
  await approve(reviewer, valId);
  await expect(
    create(pay, 'BenefitValue', { ...valued, reference: 'meals again' }),
  ).rejects.toThrow();
  const cap = {
    start,
    end: '2026-03-31',
    percent: '5',
    recoveryClass: 'Staff purchases',
    reference: 'Approved cap',
  };
  await expect(create(pay, 'RecoveryLimit', { ...cap, percent: '101' })).rejects.toThrow();
  await submit(pay, reviewer, 'RecoveryLimit', cap);
  await expect(create(pay, 'RecoveryLimit', { ...cap, reference: 'Another cap' })).rejects.toThrow(
    'Overlapping',
  );
  const asset = {
    employee,
    assetType: 'Bed',
    assetTag: 'B-1',
    movement: 'Issue',
    day: start,
    reference,
  };
  await submit(a, b, 'Custody', asset);
  await expect(create(a, 'Custody', asset)).rejects.toThrow();
  await submit(a, b, 'Custody', { ...asset, movement: 'Return' });
  const assessment = {
    serviceTeam: 'Restaurant',
    outlet: 'Bar',
    period: '2026-01',
    serviceMetric: 'Covers',
    units: '110',
    goalUnits: '100',
    owner: 'HR team',
    reference,
  };
  await expect(create(worker, 'DepartmentResult', assessment)).rejects.toThrow();
  await expect(
    create(a, 'DepartmentResult', { ...assessment, serviceMetric: 'Incidents' }),
  ).rejects.toThrow();
  await submit(a, b, 'DepartmentResult', assessment);
  await expect(create(a, 'DepartmentResult', assessment)).rejects.toThrow();
  const evidence = { day: start, verifiedThrough: '2028-01-01', owner: 'HR team', reference };
  await submit(a, b, 'FileReview', { ...evidence, employee, fileSection: 'Identification' });
  await submit(admin, manager, 'Acceptance', {
    ...evidence,
    trialArea: 'HR file review',
    milestoneStatus: 'Completed',
  });
  await expect(
    create(admin, 'LaunchControl', {
      activation: 'Live',
      verifiedThrough: '2028-01-01',
      reference,
    }),
  ).rejects.toThrow();
  expect(JSON.stringify(await call(worker))).not.toContain('HR file review');
  await submit(pay, peer, 'SchemeId', {
    employee,
    fund: 'NHF',
    memberId: 'N12345',
    start,
    reference,
  });
  await submit(admin, manager, 'ClockDevice', {
    deviceCode: 'East',
    outlet: 'Bar',
    activation: 'Live',
    reference,
  });
  const device = new ClockBridge(db, cipher);
  const clockStamp = Date.now(),
    key = 'x'.repeat(32);
  vi.stubEnv('LADYLYNX_CLOCKS', JSON.stringify({ [propertyId]: { East: key } }));
  const clockEvent = {
    hotel: propertyId,
    device: 'East',
    timestamp: clockStamp,
    eventId: 'evt1',
    number: 'QA001',
    arrival: '2026-01-03T07:00',
    departure: '2026-01-03T09:00',
    breakMinutes: 0,
    outlet: 'Bar',
  };
  const signed = {
    ...clockEvent,
    signature: createHmac('sha256', key)
      .update(JSON.stringify(Object.values(clockEvent)))
      .digest('hex'),
  };
  await expect(device.receive({ ...signed, number: 'QA002' })).rejects.toThrow();
  await expect(device.receive({ ...signed, template: 'forbidden' })).rejects.toThrow();
  const logged = await device.receive(signed);
  expect(logged.duplicate).toBe(false);
  expect((await device.receive(signed)).duplicate).toBe(true);
  await approve(b, logged.id);
  await expect(device.receive(signed)).resolves.toMatchObject({ duplicate: true });
  vi.unstubAllEnvs();

  const time = {
    employee,
    arrival: '2026-01-01T22:00',
    departure: '2026-01-02T06:00',
    breakMinutes: '30',
    outlet: 'Bar',
    reference,
  };
  const duty = { ...time, arrival: '2090-01-01T22:00', departure: '2090-01-02T06:00' };
  await submit(manager, a, 'Duty', duty);
  await expect(create(a, 'Duty', { ...duty, reference: 'dup' })).rejects.toThrow();
  expect(await call(worker)).toMatchObject({ roster: [{ attendance: 'Planned' }] });

  const work = await submit(manager, a, 'Time', time);
  await expect(
    create(a, 'PunchFile', {
      providerLines: 'QA001,2026-01-01T22:00,2026-01-02T06:00,30,Bar,EV1',
      reference,
    }),
  ).rejects.toThrow();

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
  const ownLeave = {
    start: leave.start,
    end: leave.end,
    leaveType: 'Annual',
    units: '1',
    reference,
  };
  await expect(create(outsider, 'ApplyLeave', ownLeave)).rejects.toThrow();
  await expect(create(worker, 'ApplyLeave', leave)).rejects.toThrow();
  const leaveId = await create(worker, 'ApplyLeave', ownLeave);
  await expect(approve(worker, leaveId)).rejects.toThrow();
  await approve(manager, leaveId);
  expect(await call(worker)).toMatchObject({ balances: [{ type: 'Annual', days: 0 }] });
  await expect(create(worker, 'ApplyLeave', ownLeave)).rejects.toThrow();
  const cancel = { employee, leaveId, reference: 'leave reversal' };
  await expect(create(worker, 'CancelLeave', cancel)).rejects.toThrow();
  await submit(a, b, 'CancelLeave', cancel);
  await expect(create(a, 'CancelLeave', { ...cancel, reference: 'attempt two' })).rejects.toThrow();
  expect(await call(worker)).toMatchObject({ balances: [{ type: 'Annual', days: 1 }] });
  const credit = {
    employee,
    leaveType: 'Annual',
    period: '2026-02',
    units: '1.25',
    reference: 'Monthly 02',
  };
  await submit(a, b, 'Accrual', credit);
  await expect(create(a, 'Accrual', { ...credit, reference: 'Duplicate' })).rejects.toThrow(
    'already credited',
  );
  await expect(
    create(a, 'Accrual', { ...credit, period: '2099-12', reference: 'Future' }),
  ).rejects.toThrow();
  expect(await call(worker)).toMatchObject({ balances: [{ type: 'Annual', days: 2.25 }] });
  await submit(worker, manager, 'ApplyLeave', ownLeave);
  expect(await call(worker)).toMatchObject({ balances: [{ type: 'Annual', days: 1.25 }] });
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
  await submit(pay, peer, 'Loan', {
    employee,
    day: '2026-01-01',
    category: 'Advance',
    value: '1000',
    reference: 'advance plan',
  });
  const plan = { employee, loanRef: 'advance plan', period: '2026-02', units: '3', reference };
  await submit(pay, peer, 'Schedule', plan);
  await expect(create(pay, 'Schedule', plan)).rejects.toThrow();
  await expect(
    create(pay, 'Adjustment', { employee, period, category: 'Advance', value: '1', reference }),
  ).rejects.toThrow();
  await submit(pay, peer, 'CostBase', { period, value: '1000000', units: '100', reference });

  const purchaseSite = await db.outlet.create({
    data: { propertyId, type: 'restaurant', nameI18n: { en: 'Staff meals' } },
  });
  const ticket = await db.order.create({
    data: {
      propertyId,
      outletId: purchaseSite.id,
      number: uuid().toUpperCase(),
      paymentMethod: 'manual_pos',
      status: 'delivered',
      subtotalMinor: 200000,
      totalMinor: 200000,
      taxMinor: 0,
      serviceChargeMinor: 0,
      placedAt: new Date('2026-01-04'),
    },
  });
  const purchase = { orderNumber: ticket.number, period, value: '2000', employee, reference };
  await expect(create(worker, 'StaffPurchase', purchase)).rejects.toThrow();
  const director = await member('director');
  const ceiling = await create(pay, 'PurchaseLimit', {
    employee,
    period,
    value: '2000',
    reference,
  });
  await expect(approve(peer, ceiling)).rejects.toThrow();
  await approve(director, ceiling);
  const { verifyAdminAction } = await import('../auth/super-admin-action.js');
  const root = { ...admin, mfaAt: Date.now() };
  const authorizeRoot = () =>
    verifyAdminAction(db, root, 'test', () => ({
      type: 'step_up',
      sub: root.id,
      fid: root.familyId,
      jti: uuid(),
      exp: Math.floor(Date.now() / 1000) + 120,
    }));
  await authorizeRoot();
  const instant = await create(root, 'PurchaseLimit', {
    employee,
    period: '2026-02',
    value: '2000',
    reference,
  });
  expect(
    await db.$queryRaw`select decision,reviewer from workforce_records where id=${instant}`,
  ).toEqual([{ decision: null, reviewer: null }]);
  await expect(approve(root, instant)).rejects.toThrow();
  await approve(director, instant);
  await expect(create(manager, 'StaffPurchase', { ...purchase, value: '1' })).rejects.toThrow();
  await expect(create(worker, 'StaffPurchase', purchase)).rejects.toThrow();
  const charge = await create(manager, 'StaffPurchase', { ...purchase });
  await expect(approve(manager, charge)).rejects.toThrow();
  await expect(create(manager, 'StaffPurchase', purchase)).rejects.toThrow();
  await expect(approve(pay, charge)).rejects.toThrow();
  await approve(director, charge);
  const release = await create(director, 'ReleasePurchase', {
    orderNumber: ticket.number,
    reference,
  });
  await expect(approve(director, release)).rejects.toThrow();
  await approve(await member('director'), release);
  await authorizeRoot();
  const immediate = await create(root, 'StaffPurchase', purchase);
  expect(
    await db.$queryRaw`select decision,reviewer from workforce_records where id=${immediate}`,
  ).toEqual([{ decision: null, reviewer: null }]);
  await expect(approve(root, immediate)).rejects.toThrow();
  await approve(director, immediate);
  expect(await db.payment.count({ where: { orderId: ticket.id } })).toBe(0);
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
  expect(board).toMatchObject({
    controls: expect.arrayContaining([
      expect.objectContaining({
        title: expect.stringContaining('Pay components'),
        pending: 0,
        total: 1,
      }),
    ]),
  });
  if (!board || !('records' in board)) throw Error('Missing workspace');
  const data = board.records.find((x) => x.id === run)!.lines![0].details;
  expect(data.gross).toBe('127950.00');
  expect(data.nonCash).toBe('850.00');
  expect(data.recovery).toBe('3000.00');
  expect(data.staffPurchases).toBe('2000.00');
  expect(await db.payment.count({ where: { orderId: ticket.id } })).toBe(0);
  expect(data.approvedMinutes).toBe(String(450 + 120));
  const providerLines = ['QA001', data.gross, data.deductions, data.net, data.employerCost].join(
    ',',
  );
  await expect(
    create(reviewer, 'Reconcile', {
      run,
      providerLines: providerLines.replace('QA001', 'CONTROL'),
      reference,
    }),
  ).rejects.toThrow();
  await submit(reviewer, other, 'Reconcile', { run, providerLines, reference });
  await expect(
    create(a, 'Leave', { ...leave, start: '2026-01-08', end: '2026-01-08' }),
  ).rejects.toThrow('reconciled leave');
  expect(await db.payment.count({ where: { orderId: ticket.id } })).toBe(0);
  await submit(a, b, 'Vacancy', {
    code: 'REC',
    position: 'Receptionist',
    department: 'Front desk',
    budget: '300000',
    units: '1',
    day: start,
    owner: 'HR',
    reference,
  });
  const event = { vacancy: 'REC', candidate: 'Candidate A', percent: '80', day: start, reference };
  await expect(create(a, 'Selection', { ...event, step: 'Accepted' })).rejects.toThrow();
  for (const step of ['Applied', 'Interviewed', 'References checked', 'Offered'])
    await submit(a, b, 'Selection', { ...event, step });
  const letter = await submit(a, b, 'Letter', {
    vacancy: 'REC',
    candidate: 'Candidate A',
    recipient: 'Example',
    start,
    terms: 'See attached agreement',
    contractRef: 'T1',
    reference,
    letter: 'Offer',
  });
  const letterReq = { id: uuid(), kind: 'LetterPDF', fields: { id: letter }, reason: reference };
  await expect(call(worker, letterReq)).rejects.toThrow();
  expect(await call(a, letterReq)).toHaveProperty('content');
  await expect(
    create(a, 'Departure', { employee, day: start, exitType: 'Resignation', reference }),
  ).rejects.toThrow();

  const clerk = await member('accountant');
  await submit(admin, manager, 'Grant', {
    action: 'Grant',
    duty: 'treasury',
    assignment: clerk.assignment,
    reference,
  });
  const library = (actor: User, id?: string, hotel = propertyId) =>
    db.$transaction((tx) => guides(tx, hotel, actor, cipher, id));
  const handbook = 'payroll-settlement';
  expect(await library(worker)).toMatchObject([
    { id: 'role-service' },
    { id: 'role-executive' },
    { id: 'staff-self-service' },
    { id: 'guide-library' },
  ]);
  await expect(library(worker, handbook)).rejects.toThrow();
  await expect(library(worker, 'recovery-324')).rejects.toThrow();
  await expect(
    db.$transaction((tx) => guides(tx, propertyId, admin, cipher, 'files-324', true, false, 0)),
  ).rejects.toThrow();
  await db.$transaction((tx) => guides(tx, propertyId, admin, cipher, 'files-324', true, false, 1));
  expect(await library(admin)).toContainEqual(
    expect.objectContaining({ id: 'files-324', acknowledged: true }),
  );
  await expect(library(admin, '../payroll-settlement')).rejects.toThrow();
  await expect(library(admin, handbook, uuid())).rejects.toThrow();
  for (const account of [clerk, reviewer, pay, admin, manager]) {
    expect(await library(account)).toContainEqual(expect.objectContaining({ id: handbook }));
  }
  for (const [id, pages] of [
    ['staff-lifecycle', 5],
    ['roster', 4],
    ['pay-control', 4],
    ['exchange', 4],
    ['controls', 4],
    ['publishing', 3],
    [handbook, 13],
    ['staff-self-service', 3],
    ['personnel-314', 5],
    ['finance-314', 5],
    ['files-324', 4],
    ['salary-324', 4],
    ['clocks-324', 3],
    ['roster-324', 3],
    ['payments-324', 3],
    ['closing-324', 4],
    ['statutory-324', 3],
    ['recovery-324', 3],
    ['kitchen-324', 3],
    ['supervision-324', 3],
    ['operations-247', 9],
    ['operations-235', 16],
    ['operations-223', 9],
    ['operations-212', 9],
    ['operations-202', 9],
    ['operations-192', 14],
    ['operations-182', 13],
    ['operations-172', 16],
    ['operations-162', 5],
    ['guide-library', 2],
  ] as const) {
    const pdf = await library(admin, id);
    const reader = await db.$transaction((tx) =>
      guides(tx, propertyId, admin, cipher, id, false, true),
    );
    if (!('sections' in reader)) throw Error('No reader');
    expect(reader.sections).toHaveLength(pages - 1);
    if (!('content' in pdf)) throw Error('Missing guide');
    const file = await PDFDocument.load(Buffer.from(pdf.content, 'base64'));
    expect(file.getPageCount()).toBe(pages);
    expect(file.getAuthor()).toBe('LadyLynx POS');
  }
  await submit(clerk, reviewer, 'Bank', {
    employee,
    bank: 'Sample bank',
    lastFour: '1111',
    verifiedThrough: '2099-12-31',
    reference,
  });
  const payment = { employee, run, value: data.net, outcome: 'Cleared', reference };
  await submit(clerk, reviewer, 'Payment', {
    ...payment,
    outcome: 'Rejected',
    reference: 'rejected attempt',
  });
  const attempt = await submit(clerk, reviewer, 'Payment', {
    ...payment,
    outcome: 'Unknown',
    reference: 'query',
  });
  const day = '2026-01-31';
  const investigate = { run, employee, day, attempt, result: 'Rejected', reference: 'response' };
  await expect(create(clerk, 'Resolution', investigate)).rejects.toThrow();
  await submit(admin, manager, 'SettlementPolicy', {
    settlementDesk: 'Enabled',
    certificates: 'Enabled',
    reference,
  });
  const inquiry = {
    employee,
    period,
    owner: 'Review team',
    deadline: '2026-02-01',
    finding: 'Investigating',
    reference,
  };
  await expect(create(clerk, 'PayInquiry', inquiry)).rejects.toThrow();
  const caseId = await create(reviewer, 'PayInquiry', inquiry);
  await expect(approve(reviewer, caseId)).rejects.toThrow();
  await approve(other, caseId);
  const payAcknowledgement = {
    start,
    end: '2026-01-31',
    reference,
    requestType: 'Payslip acknowledgement',
  };
  await expect(create(outsider, 'Request', payAcknowledgement)).rejects.toThrow();
  await submit(worker, a, 'Request', payAcknowledgement);
  await submit(pay, reviewer, 'CloseTrial', {
    period,
    day: start,
    milestoneStatus: 'Completed',
    owner: 'QA',
    reference,
  });
  await submit(a, b, 'RestRule', { outlet: 'Bar', minutes: '60', reference });
  const resolution = await create(clerk, 'Resolution', investigate);
  await expect(create(clerk, 'Payment', payment)).rejects.toThrow('unknown response');
  await expect(approve(clerk, resolution)).rejects.toThrow();
  await approve(other, resolution);
  await expect(
    create(clerk, 'Resolution', { ...investigate, reference: 'second' }),
  ).rejects.toThrow();
  await submit(clerk, reviewer, 'Payment', payment);
  const statement = {
    run,
    day,
    reference: 'matched statement',
    providerLines: 'QA001,' + data.net + ',' + reference,
  };
  await expect(
    create(clerk, 'Statement', { ...statement, providerLines: 'QA001,0.00,' + reference }),
  ).rejects.toThrow();
  await expect(
    create(clerk, 'Statement', {
      ...statement,
      providerLines: statement.providerLines + '\n' + statement.providerLines,
    }),
  ).rejects.toThrow();
  await submit(clerk, other, 'Statement', statement);
  const closing = {
    day,
    run,
    net: data.net,
    employerCost: data.employerCost,
    reference: 'monthly close',
  };
  await expect(create(reviewer, 'PayrollClose', closing)).rejects.toThrow();
  const desk = await call(clerk);
  if (!('settlements' in desk) || !desk.settlements) throw Error('Missing settlement desk');
  const position = desk.settlements[0];
  expect(position).toMatchObject({
    matched: true,
    outstanding: '0.00',
    balanced: true,
    ready: false,
  });
  expect(await call(worker)).not.toHaveProperty('settlements', expect.any(Array));
  expect(JSON.stringify(await call(admin))).not.toContain('matched statement');
  for (const line of position.liabilities) {
    const due = {
      run,
      day,
      creditor: line.creditor,
      value: line.remaining,
      reference: 'settle ' + line.creditor,
    };
    await expect(create(clerk, 'Remittance', { ...due, value: '99999999' })).rejects.toThrow();
    if (line === position.liabilities[0]) {
      await submit(clerk, reviewer, 'Remittance', { ...due, value: '0.01', reference: 'partial' });
      await expect(create(clerk, 'Remittance', due)).rejects.toThrow();
      due.value = (Number(due.value) - 0.01).toFixed(2);
    }
    await submit(clerk, reviewer, 'Remittance', due);
    await expect(create(clerk, 'Remittance', { ...due, reference: 'again' })).rejects.toThrow();
  }
  await expect(create(reviewer, 'PayrollClose', { ...closing, net: '0' })).rejects.toThrow();
  await expect(create(reviewer, 'PayrollClose', { ...closing, day: '2026-01-30' })).rejects.toThrow(
    'predate',
  );
  const close = await create(reviewer, 'PayrollClose', closing);
  await expect(approve(reviewer, close)).rejects.toThrow();
  await approve(other, close);
  await expect(
    create(reviewer, 'PayrollClose', { ...closing, reference: 'again' }),
  ).rejects.toThrow('closed');

  await expect(create(clerk, 'Payment', { ...payment, reference: 'retry' })).rejects.toThrow();
  await expect(create(pay, 'Run', { period, reference: 'repeat' })).rejects.toThrow();
  const self = await call(worker);
  expect(JSON.stringify(self)).not.toContain('Payee risk review');
  expect(JSON.stringify(self)).not.toContain('possibleDuplicates');
  if (!self || !('personal' in self)) throw Error('Missing payslip');
  expect(self.personal).toHaveLength(1);
  expect(JSON.stringify(self)).not.toContain('PRIVATEQA');
  expect(JSON.stringify(await call(admin))).not.toContain('PRIVATEQA');
  expect(JSON.stringify(await call(outsider))).not.toContain('Sample employee');
  await expect(call({ ...worker, roles: [] })).rejects.toThrow();

  const fetchFile = async (u: User, kind: string, fields: Data) => {
    const res = await call(u, { id: uuid(), kind, fields, reason: reference });
    if (!('content' in res) || !res.content) throw Error('File unavailable');
    return Buffer.from(res.content, 'base64');
  };
  expect(self.personal[0].ytdGross).toBe(data.gross);
  expect((await PDFDocument.load(await fetchFile(worker, 'Slip', { period }))).getPageCount()).toBe(
    1,
  );
  await expect(fetchFile(outsider, 'Slip', { period })).rejects.toThrow();
  await expect(fetchFile(reviewer, 'CloseReport', { id: run })).rejects.toThrow();
  await expect(fetchFile(pay, 'Journal', { id: run })).rejects.toThrow();
  await submit(admin, manager, 'Tools', {
    documents: 'Enabled',
    clock: 'Enabled',
    offCycle: 'Enabled',
    corrections: 'Enabled',
    exports: 'Enabled',
    reference,
  });
  await submit(admin, manager, 'ClockModel', {
    deviceCode: 'East',
    activation: 'Live',
    terminalModel: 'UA760',
    reference,
  });
  vi.stubEnv('LADYLYNX_CLOCKS', JSON.stringify({ [propertyId]: { East: key } }));
  for (const direction of ['IN', 'OUT']) {
    const event = {
      hotel: propertyId,
      device: 'East',
      timestamp: Date.now(),
      eventId: 'sample' + direction,
      model: 'UA760',
      number: 'QA001',
      at: '2026-03-01T' + (direction === 'IN' ? '08' : '17') + ':00',
      direction,
      breakMinutes: 0,
      outlet: 'Bar',
    };
    const punch = {
      ...event,
      signature: createHmac('sha256', key)
        .update(JSON.stringify(['punch-v1', ...Object.values(event)]))
        .digest('hex'),
    };
    await expect(device.punch({ ...punch, outlet: 'other' })).rejects.toThrow();
    const result = await device.punch(punch);
    expect(result.duplicate).toBe(false);
    if (direction === 'OUT') await approve(b, result.id.slice(0, 36));
    expect((await device.punch(punch)).duplicate).toBe(true);
  }
  vi.unstubAllEnvs();
  expect((await fetchFile(pay, 'PAYESchedule', { id: run, group: 'Test' })).toString()).toContain(
    'QA001',
  );
  await expect(fetchFile(pay, 'PAYESchedule', { id: run, group: 'Missing' })).rejects.toThrow();

  await expect(fetchFile(pay, 'PensionDraft', { id: run })).rejects.toThrow();
  const route = { employerCode: 'DEMO', activation: 'Live', reference };
  const mapping = { pfa: 'Sample', pfaCode: '001', reference };
  const calendar = await submit(admin, manager, 'Calendar', {
    scheme: 'Employee pension',
    authority: 'Test',
    deadline: '2026-02-01',
    owner: 'Payroll',
    reference,
  });
  const filing = { calendar, day: '2026-01-31', reference: 'stage1', filingStep: 'Prepared' };
  await expect(create(pay, 'FilingStage', { ...filing, filingStep: 'Closed' })).rejects.toThrow();
  await submit(pay, reviewer, 'FilingStage', filing);
  const cycle = {
    code: 'A1',
    period,
    frequency: 'Monthly',
    start,
    end: '2026-01-31',
    day: '2026-01-31',
    deadline: '2026-01-27',
    reference,
  };
  const cycleId = await submit(admin, manager, 'Cycle', cycle);
  const cyclePay = {
    employee,
    cycleId,
    payBasis: 'Fixed period',
    hourlyRate: '10000',
    amount: '2500',
    otherDeductions: '500',
    reference: 'pay123',
  };
  await expect(create(pay, 'CyclePay', cyclePay)).rejects.toThrow('open pay month');
  const receipt192 = {
    employee,
    period,
    cycleReference: 'pay123',
    value: '12000',
    day: '2026-01-31',
    reference: 'paid123',
  };
  await expect(create(pay, 'CycleReceipt', receipt192)).rejects.toThrow();
  const cycle192 = await submit(admin, manager, 'Cycle', {
    ...cycle,
    code: 'B1',
    period: '2026-04',
    start: '2026-04-01',
    end: '2026-04-30',
    day: '2026-04-30',
    deadline: '2026-04-27',
    reference: 'April cycle',
  });
  await submit(pay, reviewer, 'CyclePay', {
    ...cyclePay,
    cycleId: cycle192,
    reference: 'April pay',
  });
  await expect(
    create(pay, 'CyclePay', { ...cyclePay, cycleId: cycle192, reference: 'overlap' }),
  ).rejects.toThrow('Overlapping employee pay cycles');
  const credit192 = {
    ...receipt192,
    period: '2026-04',
    cycleReference: 'April pay',
    day: '2026-04-30',
  };
  await expect(create(pay, 'CycleReceipt', { ...credit192, value: '13000' })).rejects.toThrow();
  await submit(pay, reviewer, 'CycleReceipt', credit192);
  await expect(
    create(pay, 'CycleReceipt', { ...credit192, reference: 'duplicate' }),
  ).rejects.toThrow();
  await submit(a, b, 'JoinCheck', {
    employee,
    joinStep: 'Orientation',
    milestoneStatus: 'Completed',
    owner: 'HR',
    deadline: start,
    verifiedThrough: '2099-01-01',
    reference,
  });
  await submit(pay, reviewer, 'CostCentre', {
    department: 'Bar',
    period,
    budget: '250000',
    value: '2000',
    reference,
  });
  await submit(pay, reviewer, 'ParallelLedger', {
    employee,
    period,
    gross: '100000',
    paye: '5000',
    employeePension: '8000',
    otherDeductions: '0',
    net: '87000',
    employerCost: '110000',
    reference,
  });
  await expect(
    create(worker, 'CostCentre', { department: 'Bar', period, budget: '1', value: '1', reference }),
  ).rejects.toThrow();
  await submit(pay, reviewer, 'LabourPlan', {
    period,
    budget: '200000',
    value: '1000000',
    units: '31',
    reference: 'budget192',
  });
  await expect(
    create(worker, 'LabourPlan', {
      period,
      budget: '1',
      value: '2',
      units: '3',
      reference: 'blocked192',
    }),
  ).rejects.toThrow();
  await submit(a, b, 'LetterDesign', {
    heading: 'Example hotel',
    accent: 'Navy',
    reference: 'Stationery1',
  });
  const signedLetter = await submit(a, b, 'StaffLetter', {
    employee,
    letterType: 'Confirmation',
    day: start,
    instructions: 'Test letter',
    reference: 'HR1',
  });
  await expect(fetchFile(worker, 'StaffLetterPDF', { id: signedLetter })).rejects.toThrow();
  expect(
    (
      await PDFDocument.load(await fetchFile(a, 'StaffLetterPDF', { id: signedLetter }))
    ).getPageCount(),
  ).toBe(1);
  await submit(a, b, 'CandidateStage', {
    candidateCode: 'R1',
    position: 'Bar',
    hiringStage: 'Applied',
    day: start,
    reference: 'application1',
  });
  await submit(a, b, 'WelfareAward', {
    employee,
    welfareType: 'Uniform',
    start,
    end: '2026-12-31',
    units: '2',
    reference: 'uniform1',
  });
  await submit(a, b, 'StaffAppraisal', {
    employee,
    period,
    appraisalResult: 'Meets expectations',
    goal: 'Attendance',
    deadline: '2027-01-01',
    reference: 'goals1',
  });
  await submit(a, b, 'GoalCheck', {
    employee,
    period,
    goal: 'Attendance',
    percent: '80',
    deadline: '2027-01-01',
    reference: 'progress1',
  });
  await submit(a, b, 'ExitStep', {
    employee,
    handoverStep: 'Notice',
    milestoneStatus: 'Assigned',
    owner: 'HR',
    deadline: '2027-01-01',
    reference: 'exit192',
  });
  await submit(admin, manager, 'RouteQuote', {
    gateway: 'Paystack',
    fee: '10',
    percent: '1',
    budget: '100000',
    verifiedThrough: '2028-12-31',
    reference: 'pricing1',
  });
  await submit(pay, reviewer, 'SalesBonus', {
    employee,
    period: '2026-03',
    budget: '0',
    percent: '5',
    reference: 'direct01',
  });

  await expect(create(admin, 'Cycle', cycle)).rejects.toThrow();
  const unavailable = {
    employee,
    start: '2027-01-01',
    end: '2027-01-02',
    availability: 'Unavailable',
    reference: 'rest1',
  };
  await submit(a, b, 'Availability', unavailable);
  await expect(create(worker, 'Availability', unavailable)).rejects.toThrow();
  const kpi = {
    employee,
    outlet: 'Bar',
    period: '2026-02',
    metric: 'Bar sales',
    units: '8',
    goalUnits: '6',
    value: '1000',
    reference: 'kpi1',
  };
  await submit(a, b, 'HotelKPI', kpi);
  await expect(
    create(a, 'HotelKPI', { ...kpi, goalUnits: '0', reference: 'kpi2' }),
  ).rejects.toThrow();
  const recurring = {
    employee,
    category: 'Meal allowance',
    start: '2027-01-01',
    end: '2027-03-31',
    value: '1500',
    reference: 'meal1',
  };
  await submit(pay, peer, 'Recurring', recurring);
  await expect(create(pay, 'Recurring', { ...recurring, reference: 'meal2' })).rejects.toThrow();
  await submit(pay, peer, 'StopRecurring', {
    employee,
    period: '2027-02',
    originalRef: 'meal1',
    reference: 'end1',
  });
  const receipt = { calendar, channelName: 'PenCentral', day: '2026-01-31', reference };
  await expect(
    create(pay, 'PortalReceipt', { ...receipt, response: 'Accepted' }),
  ).rejects.toThrow();
  for (const response of ['Submitted', 'Rejected', 'Submitted', 'Accepted'])
    await submit(pay, reviewer, 'PortalReceipt', { ...receipt, response });
  expect((await fetchFile(pay, 'ComplianceRegister', { id: run })).toString()).toContain(
    'Accepted',
  );
  await expect(fetchFile(worker, 'ComplianceRegister', { id: run })).rejects.toThrow();
  await submit(admin, manager, 'FileProvider', {
    ...route,
    provider: 'PenCentral',
    instructions: 'employer period staff employee rsa pfa employeePension employerPension total'
      .split(' ')
      .map((x) => x + '=' + x)
      .join('\n'),
  });
  await submit(admin, manager, 'PensionRoute', route);
  await submit(admin, manager, 'PensionCode', mapping);
  await expect(fetchFile(worker, 'PensionDraft', { id: run })).rejects.toThrow();
  const draftLine = {
    period,
    rsa: 'PEN123456789012',
    staff: 'Test',
    employee: 'Example',
    pfa: 'Sample',
    employeePension: '5.20',
    employerPension: '7.80',
  };
  const routeRows = [
    { id: 'one', kind: 'PensionRoute', fields: route },
    { id: 'two', kind: 'PensionCode', fields: mapping },
  ];
  expect(
    JSON.parse(Buffer.from(pensionDraft([draftLine], period, routeRows), 'base64').toString())
      .data[0],
  ).toMatchObject({ 'total_amt.(naira)': 13, pfa_code: '001' });
  expect(() => pensionDraft([draftLine, draftLine], period, routeRows)).toThrow();

  await expect(fetchFile(worker, 'FilingPack', { id: run })).rejects.toThrow();
  expect(
    (await PDFDocument.load(await fetchFile(pay, 'FilingPack', { id: run }))).getPageCount(),
  ).toBe(6);
  for (const form of [
    'AnnualRegister',
    'HealthSchedule',
    'NHFSchedule',
    'ITFSchedule',
    'NSITFSchedule',
    'PAYESchedule',
    'PensionSchedule',
    'RemittanceEvidence',
    'SupplementRegister',
  ]) {
    await expect(fetchFile(worker, form, { id: run })).rejects.toThrow();
    const file = (await fetchFile(pay, form, { id: run })).toString();
    expect(file).toContain('period');
    if (form === 'NHFSchedule') {
      expect(file).toContain('N12345');
      expect(file).not.toContain('PRIVATEQA');
    }
  }
  expect(
    (await PDFDocument.load(await fetchFile(worker, 'TaxStatement', { period }))).getPageCount(),
  ).toBe(1);

  await expect(fetchFile(worker, 'CloseReport', { id: run })).rejects.toThrow();
  await expect(fetchFile(clerk, 'CloseReport', { id: run })).rejects.toThrow();
  expect(
    (await PDFDocument.load(await fetchFile(reviewer, 'CloseReport', { id: run }))).getPageCount(),
  ).toBe(1);
  await submit(admin, manager, 'ExchangePolicy', {
    exchange: 'Enabled',
    bankPartner: 'Bank',
    ledgerPartner: 'Books',
    authorityPartner: 'Bureau',
    accounts: 'A,B,C,D,E,F,G,H,I,J',
    reference,
  });
  const statutory = await submit(clerk, reviewer, 'Exchange', {
    run,
    reference: 'STAT01',
    channel: 'Statutory',
  });
  expect((await fetchFile(reviewer, 'BatchCSV', { id: statutory })).toString()).toContain(
    'Bureau,STAT01',
  );

  const request = { run, reference: 'EXP01', channel: 'Ledger' };
  const batch = await create(clerk, 'Exchange', request);
  await approve(reviewer, batch);
  expect((await fetchFile(clerk, 'BatchCSV', { id: batch })).toString()).toContain('Books,EXP01');
  await expect(fetchFile(worker, 'BatchCSV', { id: batch })).rejects.toThrow();
  await expect(create(clerk, 'Exchange', { ...request, channel: 'Bank' })).rejects.toThrow();
  await submit(clerk, reviewer, 'Receipt', {
    batchRef: 'EXP01',
    reference,
    processorResult: 'Accepted',
  });
  await expect(fetchFile(clerk, 'BatchCSV', { id: batch })).rejects.toThrow();

  await expect(fetchFile(worker, 'Journal', { id: run })).rejects.toThrow();
  expect((await fetchFile(pay, 'Journal', { id: run })).toString()).toContain('Net payable');
  expect((await fetchFile(reviewer, 'Liabilities', { id: run })).toString()).toContain(
    'employeePension',
  );
  const id = uuid();
  const fields = { employee, documentType: 'Contract', verifiedThrough: '2028-01-01', reference };
  const doc = { id, kind: 'Document', fields, reason: reference };
  await expect(call(a, { ...doc, scan: 'YWJj' })).rejects.toThrow('Invalid JPEG');
  const scan = (
    await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } })
      .png()
      .toBuffer()
  ).toString('base64');
  const manual = {
    id: uuid(),
    kind: 'Guide',
    scan,
    reason: reference,
    fields: {
      code: 'POS',
      title: 'Counter checks',
      topic: 'Till',
      audience: 'waiter',
      introduction: 'Check the terminal',
      instructions: 'Open the till',
      video: 'None',
      learning: 'Required',
      deadline: '2099-12-31',
      reference,
    },
  };
  await call(admin, manual);
  await expect(library(worker, manual.id)).rejects.toThrow();
  await approve(manager, manual.id);
  await expect(library(pay, manual.id)).rejects.toThrow();
  const uploaded = await library(worker, manual.id);
  if (!('content' in uploaded)) throw Error('Guide PDF');
  expect((await PDFDocument.load(Buffer.from(uploaded.content, 'base64'))).getAuthor()).toBe(
    'LadyLynx POS',
  );
  await db.$transaction((tx) => guides(tx, propertyId, worker, cipher, manual.id, true));
  expect(await library(worker)).toContainEqual(
    expect.objectContaining({ id: manual.id, acknowledged: true }),
  );
  const revision = { ...manual, id: uuid() };
  await call(admin, revision);
  await approve(manager, revision.id);
  await expect(library(worker, manual.id)).rejects.toThrow();
  expect(await library(worker)).toContainEqual(
    expect.objectContaining({ id: revision.id, edition: 'v2', acknowledged: false }),
  );
  await submit(admin, manager, 'Withdraw', { code: 'POS', reference });
  await expect(library(worker, revision.id)).rejects.toThrow();

  await call(a, { ...doc, scan });
  await submit(admin, manager, 'Retention', { units: '365', hold: 'Released', reference });
  await expect(create(b, 'Dispose', { scanId: id, reference })).rejects.toThrow();
  await submit(admin, manager, 'Assurance', {
    control: 'Privacy assessment',
    owner: 'Privacy lead',
    verifiedThrough: '2099-12-31',
    reference,
  });
  await expect(create(reviewer, 'Readiness', { day: '2026-01-01', reference })).rejects.toThrow();

  await expect(fetchFile(manager, 'Scan', { id })).rejects.toThrow();
  await expect(fetchFile(worker, 'Scan', { id })).rejects.toThrow();
  expect((await sharp(await fetchFile(b, 'Scan', { id })).metadata()).format).toBe('jpeg');
  await approve(b, id);
  expect(JSON.stringify(await call(a))).not.toContain(scan);
  const extra = {
    employee,
    period,
    purpose: 'Back pay',
    gross: '2000',
    net: '1500',
    employeePension: '200',
    paye: '300',
    otherDeductions: '0',
    employerCost: '2500',
    reference: 'extra pay',
  };
  await expect(create(pay, 'Supplement', { ...extra, net: '1499' })).rejects.toThrow();
  const extraId = await create(pay, 'Supplement', extra);
  await expect(approve(peer, extraId)).rejects.toThrow();
  await approve(reviewer, extraId);
  expect(await call(worker)).toMatchObject({ supplements: [{ net: '1500' }] });
  const { purpose: _, ...proof } = extra;
  await expect(create(pay, 'YearOpening', proof)).rejects.toThrow('precede internal pay');
  await expect(create(worker, 'YearCheck', proof)).rejects.toThrow();
  await submit(pay, reviewer, 'YearCheck', proof);
  expect(await call(pay)).toMatchObject({
    sheets: expect.arrayContaining([
      expect.objectContaining({
        title: expect.stringContaining('Year-to-date register'),
        rows: [
          expect.objectContaining({
            number: 'QA001',
            months: '1',
            supplements: '1',
            gross: '129950.00',
            check: expect.stringContaining('System less independent'),
          }),
        ],
      }),
    ]),
  });
  expect(JSON.stringify(await call(worker))).not.toContain('Year-to-date register');
  expect(await call(admin)).toMatchObject({ trends: [{ payees: 1 }], supplements: [] });
  expect(JSON.stringify(await call(admin))).not.toContain(data.employerCost);
  const correction = {
    employee,
    run,
    treatment: 'Arrears',
    period: '2026-02',
    value: '1000',
    reference: 'prior pay',
  };
  await expect(
    create(pay, 'Correction', { ...correction, reference: 'extra pay' }),
  ).rejects.toThrow();
  await expect(create(pay, 'Correction', { ...correction, period })).rejects.toThrow();
  await submit(pay, peer, 'Correction', correction);
  await expect(create(pay, 'Correction', correction)).rejects.toThrow();
  const next = await create(pay, 'Run', { period: correction.period, reference });
  const check = await call(reviewer);
  if (!('records' in check)) throw Error('Missing preview');
  expect(check.records.find((x) => x.id === next)?.lines?.[0].details.gross).toBe('121000.00');
  await expect(create(outsider, 'ClockIn', {})).rejects.toThrow();
  for (const kind of ['PersonnelPDF', 'StaffCard', 'CardSheet']) {
    await expect(fetchFile(worker, kind, { id: employee })).rejects.toThrow();
    expect(
      (await PDFDocument.load(await fetchFile(a, kind, { id: employee }))).getPageCount(),
    ).toBeGreaterThan(0);
  }
  const issue = () =>
    call(a, { id: uuid(), kind: 'Station', fields: { outlet: 'Bar' }, reason: reference });
  await expect(create(worker, 'Station', { outlet: 'Bar' })).rejects.toThrow();
  const toggle = { featureName: 'Station', reference };
  await submit(admin, manager, 'ModuleSwitch', { ...toggle, activation: 'Paused' });
  await expect(issue()).rejects.toThrow();
  await submit(admin, manager, 'ModuleSwitch', { ...toggle, activation: 'Live' });
  const token = await issue();
  if (!('pin' in token)) throw Error('Station missing');
  await expect(create(worker, 'ClockIn', { station: '00000000' })).rejects.toThrow();
  await create(worker, 'ClockIn', { station: token.pin });
  await expect(create(worker, 'ClockIn', {})).rejects.toThrow();
  const active = await call(worker);
  if (!('clock' in active) || !active.clock?.reference) throw Error('Missing punch');
  const punch = { reference: active.clock.reference, breakMinutes: '0' };
  await expect(create(worker, 'ClockOut', { ...punch, reference: 'stale' })).rejects.toThrow();
  await create(worker, 'MissedPunch', punch);
  await expect(create(worker, 'MissedPunch', punch)).rejects.toThrow();
  await create(worker, 'ClockIn', {});
  const timer = await call(worker);
  if (!('clock' in timer) || !timer.clock?.reference) throw Error('Missing second punch');
  const [stamp] = await db.$queryRaw<
    { arrival: string }[]
  >`select to_char(now() at time zone 'Africa/Lagos'-interval '1 hour','YYYY-MM-DD"T"HH24:MI') arrival`;
  const updated = cipher.encrypt(JSON.stringify({ ...timer.clock, ...stamp }));
  await db.$executeRaw`update workforce_clock set sealed=${updated} where employee=${employee}`;
  const task = await create(worker, 'ClockOut', {
    reference: timer.clock.reference,
    breakMinutes: '5',
  });
  await expect(approve(worker, task)).rejects.toThrow();
  await approve(manager, task);
  await expect(
    create(worker, 'ClockOut', { reference: timer.clock.reference, breakMinutes: '5' }),
  ).rejects.toThrow();
  await approve(reviewer, next);
  const netLine = check.records.find((x) => x.id === next)!.lines![0].details;
  await submit(reviewer, other, 'Reconcile', {
    run: next,
    reference: 'internal',
    providerLines: [
      'QA001',
      netLine.gross,
      netLine.deductions,
      netLine.net,
      netLine.employerCost,
    ].join(','),
  });
  // Supply a second closed pilot month by copying the independently settled fixture.
  const pilot = uuid();
  const prior = await db.$queryRaw<
    { kind: string; sealed: string }[]
  >`select kind,sealed from workforce_records where property_id=${propertyId} and decision='Approved'`;
  for (const row of prior) {
    const x = JSON.parse(cipher.decrypt(row.sealed));
    if (row.kind === 'Payment' && x.fields.outcome !== 'Cleared') continue;
    const root = row.kind === 'Run' && x.fields.period === period;
    if (!root && x.fields.run !== run) continue;
    if (root) x.fields.period = '2025-12';
    else x.fields.run = pilot;
    await db.$executeRaw`insert into workforce_records(property_id,id,kind,author,reviewer,decision,decided,sealed)values(${propertyId},${root ? pilot : uuid()},${row.kind},${pay.id},${other.id},'Approved',now(),${cipher.encrypt(JSON.stringify(x))})`;
  }
  const gateway = 'Paystack',
    verifiedThrough = '2099-12-31';
  for (const control of descriptor('control').options!)
    await submit(admin, manager, 'Assurance', { control, owner: 'QA', verifiedThrough, reference });
  const [date] = await db.$queryRaw<
    { day: string }[]
  >`select (now() at time zone 'Africa/Lagos')::date::text as "day"`;
  await expect(create(reviewer, 'Readiness', { day: date.day, reference })).rejects.toThrow(
    'Resolve overdue',
  );
  await submit(reviewer, other, 'Filing', { calendar, day: receipt.day, value: '200', reference });
  await submit(reviewer, other, 'Readiness', { day: date.day, reference });
  const accountNo = '1234561111',
    bankCode = '044',
    holder = 'QA Example';
  await submit(clerk, reviewer, 'Destination', {
    gateway,
    employee,
    bankCode,
    accountNo,
    holder,
    verifiedThrough,
    reference,
  });
  const parallel = {
    run: next,
    providerLines: [
      'QA001',
      netLine.gross,
      netLine.paye,
      netLine.employeePension,
      (Number(netLine.deductions) - Number(netLine.paye) - Number(netLine.employeePension)).toFixed(
        2,
      ),
      netLine.net,
      netLine.employerCost,
    ].join(','),
    reference,
  };
  await expect(
    create(pay, 'ParallelCheck', { ...parallel, providerLines: 'wrong,1,1,1,1' }),
  ).rejects.toThrow();
  await submit(pay, reviewer, 'ParallelCheck', parallel);
  const order = { gateway, run: next, net: netLine.net, reference: 'batch' };
  await expect(create(clerk, 'Disburse', order)).rejects.toThrow();
  vi.stubEnv(
    'LADYLYNX_PAYOUTS',
    JSON.stringify({
      [propertyId]: { Paystack: { live: true, secret: 'fake-secret-qa', limitMinor: 100000000 } },
    }),
  );
  try {
    await submit(admin, manager, 'GatewayTest', {
      gateway,
      vault: 'primary',
      verifiedThrough,
      reference,
      instructions: 'acct1\nsend2\ntime3\nrej04\nrev05',
    });
    await expect(
      create(admin, 'PayoutPolicy', {
        gateway,
        activation: 'Live',
        value: '900000',
        verifiedThrough,
        reference,
      }),
    ).rejects.toThrow('disabled');
    await expect(create(clerk, 'Disburse', order)).rejects.toThrow();
    // Exercise the original adapter path with a test-only module spy and fake transport.
    const payments = vi.spyOn(pilotMode, 'livePayrollEnabled').mockReturnValue(true);
    await submit(admin, manager, 'PayoutPolicy', {
      gateway,
      activation: 'Live',
      value: '900000',
      verifiedThrough,
      reference,
    });
    await db.webhookSubscription.create({
      data: {
        propertyId,
        name: 'QA',
        url: 'https://example.invalid',
        events: [
          'transfer.disputed',
          'transfer.cleared',
          'ledger.posted',
          'supplier.changed',
          'device.changed',
          'outlet.changed',
        ],
        secretEncrypted: 'fixture',
      },
    });
    await db.outlet.create({ data: { propertyId, type: 'restaurant', nameI18n: { en: 'Bar' } } });
    expect(await db.webhookEvent.count({ where: { propertyId, type: 'outlet.changed' } })).toBe(1);
    await submit(clerk, reviewer, 'Disburse', order);
    await expect(create(clerk, 'Disburse', order)).rejects.toThrow();
    await expect(
      create(clerk, 'Payment', { ...payment, run: next, value: order.net }),
    ).rejects.toThrow();
    const service = new PayrollDispatcher(db, cipher);
    let sends = 0;
    const details = { account_number: accountNo, bank_code: bankCode };
    const mock: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/transfer') {
        sends++;
        throw Error('lost response');
      }
      expect(init?.redirect).toBe('error');
      return Response.json({
        status: true,
        data: {
          ...details,
          account_name: holder,
          details,
          recipient_code: 'RCP_qa',
          active: true,
          recipient: { details },
          reference: path.split('/').pop(),
          currency: 'NGN',
          status: 'success',
          amount: Math.round(Number(order.net) * 100),
        },
      });
    };
    const windowFields = {
      gateway,
      arrival: '2026-01-01T08:00',
      activation: 'Paused',
      reference: 'hold-01',
    };
    await submit(admin, manager, 'TransferWindow', windowFields);
    await service.tick(mock);
    expect(
      await db.$queryRaw`select status from payroll_dispatch where property_id=${propertyId}`,
    ).toEqual([{ status: 'queued' }]);
    await submit(admin, manager, 'TransferWindow', {
      ...windowFields,
      activation: 'Live',
      reference: 'resume-02',
    });
    payments.mockReturnValue(false);
    const forbidden = vi.fn(mock);
    await service.tick(forbidden);
    expect(forbidden).not.toHaveBeenCalled();
    expect(
      await db.$queryRaw`select status from payroll_dispatch where property_id=${propertyId}`,
    ).toEqual([{ status: 'queued' }]);
    payments.mockReturnValue(true);
    await service.tick(mock);
    await db.$executeRaw`update payroll_dispatch set due=now() where property_id=${propertyId}`;
    await Promise.all([service.tick(mock), service.tick(mock)]);
    const costs = await db.$queryRaw<
      { location: string }[]
    >`select location from store_postings where property_id=${propertyId} and debit='Payroll expense'`;
    expect(costs.length).toBeGreaterThan(0);
    expect(costs.every((x) => x.location !== 'shared')).toBe(true);
    expect(sends).toBe(1);
    const state = await call(reviewer);
    expect(state).toMatchObject({ transfers: [{ status: 'cleared' }] });
    expect(JSON.stringify(state)).not.toContain(accountNo);
    await db.$executeRaw`update payroll_dispatch set due=now() where property_id=${propertyId}`;
    await service.tick(async () => {
      throw Error('status check unavailable');
    });
    expect(await db.webhookEvent.count({ where: { propertyId, type: 'transfer.disputed' } })).toBe(
      1,
    );
    expect(sends).toBe(1);
    const events = await db.webhookEvent.findMany({ where: { propertyId } });
    expect(events.filter((x) => x.type === 'transfer.cleared')).toHaveLength(1);
    expect(events.some((x) => x.type === 'ledger.posted')).toBe(true);
    expect(events.some((x) => x.type === 'transfer.queued')).toBe(false);
    expect(JSON.stringify(events)).not.toContain(accountNo);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
  const newcomer = await submit(a, b, 'Employee', {
    ...profile,
    number: 'QA002',
    login: '',
    legalName: 'New starter',
  });
  const yearStart = {
    ...proof,
    employee: newcomer,
    period: '2026-05',
    reference: 'Opening evidence',
  };
  const yId = await create(pay, 'YearOpening', yearStart);
  await expect(approve(peer, yId)).rejects.toThrow();
  await approve(reviewer, yId);
  await expect(
    create(pay, 'YearOpening', { ...yearStart, reference: 'duplicate' }),
  ).rejects.toThrow('once per employee');
  await expect(
    create(pay, 'Supplement', { ...extra, employee: newcomer, reference: 'already included' }),
  ).rejects.toThrow('covered');
  await submit(pay, reviewer, 'YearCheck', { ...yearStart, reference: 'Compare opening' });
  expect(await call(reviewer)).toMatchObject({
    sheets: expect.arrayContaining([
      expect.objectContaining({
        title: expect.stringContaining('Year-to-date register'),
        rows: expect.arrayContaining([
          expect.objectContaining({ number: 'QA002', opening: '2026-05', check: 'Matched' }),
        ]),
      }),
    ]),
  });
  const raw =
    await db.$queryRaw`select sealed from workforce_records where property_id=${propertyId}`;
  expect(JSON.stringify(raw)).not.toContain('PRIVATEQA');
});
