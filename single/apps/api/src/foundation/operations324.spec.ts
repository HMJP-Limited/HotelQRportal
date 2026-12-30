import { it, expect } from 'vitest';
import * as ops from './operations324.js';
const day = '2027-01-01';
it('holds incomplete separation and detects missed personnel deadlines', () => {
  const fields = {
    employee: 'a',
    day,
    deadline: day,
    caseType: 'Final clearance',
    milestoneStatus: 'Completed',
    owner: 'HR',
    outcomeNote: 'Reviewed',
    reference: 'a',
  };
  expect(() => ops.caseCheck([], fields)).toThrow();
  expect(
    ops.cases(
      [{ id: '1', kind: 'PersonnelCase', fields: { ...fields, milestoneStatus: 'Assigned' } }],
      '2027-01-02',
    )[0].followUp,
  ).toBe('Overdue');
});
it('budgets full window cover with leave and overtime', () => {
  const fields = {
    arrival: day + 'T08:00',
    departure: day + 'T18:00',
    occupiedRooms: '11',
    minimumStaff: '1',
    roomsPerWorker: '10',
    standardHours: '8',
    restHours: '10',
    hourlyRate: '1000',
    outlet: 'Main',
    department: 'Rooms',
  };
  ops.planCheck(fields);
  const rows = [
    { kind: 'CoveragePlan', id: 'p', fields },
    { kind: 'Employee', id: 'a', fields: { number: 'A', department: 'Rooms' } },
    { kind: 'Duty', id: 'd', fields: { ...fields, employee: 'a', breakMinutes: '0' } },
  ];
  expect(ops.coverage(rows)[0]).toMatchObject({ relief: '1', wholeShiftEstimate: '11000.00' });
  expect(
    ops.coverage([
      ...rows,
      { kind: 'Leave', id: 'l', fields: { employee: 'a', start: day, end: day } },
    ])[0].relief,
  ).toBe('2');
});
it('explains arrears, deductions and aggregate payroll exposure', () => {
  const run = (period: string, gross: string, net: string) => ({
    id: period,
    kind: 'Run',
    fields: { period },
    lines: [{ employee: 'a', number: 'A', details: { gross, net } }],
  });
  const check = ops.variance(
    [
      run('2026-11', '100', '90'),
      { id: 'rule', kind: 'ReleaseRule', fields: { percent: '20', budget: '80' } },
    ],
    run('2026-12', '150', '85'),
  )[0];
  expect(check.review).toContain('Batch limit');
  expect(check.review).toContain('High deductions');
  expect(check.deductionChange).toBe('55.00');
});
import { sandbox } from './rehearsal.js';
it('separates confirmed funds from disputes and limits retries', () => {
  const item = {
    batch: 'B',
    gateway: 'Gateway',
    day,
    status: 'cleared',
    checks: '1',
    monitor: 'normal',
    minor: 1500,
  };
  expect(ops.settlementCutoff([item, { ...item, monitor: 'disputed' }])[0]).toMatchObject({
    confirmed: '1',
    exceptionValue: '15.00',
  });
  for (const scenario of ['Provider offline', 'Timeout', 'Destination changed', 'Mixed batch']) {
    const result = sandbox({ scenario, count: '2', base: '120000', months: '1' });
    expect(result[1].monthLock).toBe('Blocked');
  }
});
import { closingChecks } from './management-accounts.js';
it('keeps a balanced suspense ledger visible for classification', () => {
  const result = closingChecks(
    [
      { account: 'Suspense', opening: '-1', closing: '-2', debit: '0', credit: '1' },
      { account: 'Cash', opening: '1', closing: '2', debit: '1', credit: '0' },
    ],
    new Map([['Cash', 'Asset']]),
  );
  expect(result.map((x) => x.difference)).toEqual(['0.00', '0.00', '-2']);
});
it('expires duties on the next local date without reviving earlier grants', () => {
  const g = {
    kind: 'Grant',
    id: 'g',
    fields: { assignment: '1', duty: 'review', action: 'Grant', accessUntil: day },
  };
  expect(ops.specialist([g], ['1'], 'review', day)).toBe(true);
  expect(
    ops.specialist(
      [g, { ...g, fields: { ...g.fields, accessUntil: '' } }],
      ['1'],
      'review',
      '2027-01-02',
    ),
  ).toBe(false);
  expect(ops.specialist([g], ['2'], 'review', day)).toBe(false);
});
