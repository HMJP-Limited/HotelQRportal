import { expect, it } from 'vitest';
import {
  assurance,
  certification,
  commissioning,
  integrity,
  onboarding,
  packets,
  rewards,
  variances,
} from './workforce-commissioning.js';
import { allocate } from './workforce-planning.js';
import { trials } from './workforce-launch.js';
import type { Data } from './model.js';
const today = '2026-12-30';
const row = (kind: string, fields: Data, id = kind) => ({ id, kind, fields, decision: 'Approved' });
const emp = row('Employee', { login: 'a', number: 'S1', department: 'Bar' }, 'e');
const shift = row('Time', {
  employee: 'e',
  arrival: today + 'T08:00',
  departure: today + 'T17:00',
  outlet: 'Pool',
  breakMinutes: '0',
  reference: 'work',
});
const line = {
  employee: 'e',
  number: 'S1',
  details: {
    basic: '100',
    variable: '5',
    gross: '105',
    net: '95',
    paye: '10',
    employeePension: '0',
    employerCost: '105',
    serviceShare: '5',
  },
};
const run = { ...row('Run', { period: '2026-12' }), lines: [line] };
it('collapses grants, distinguishes pending staff and flags matching names', () => {
  const result = commissioning(
    [emp, { ...row('Employee', { login: 'b' }), decision: null }],
    ['a', 'a', 'b', 'c'].map((id) => ({ id, name: 'Ada' })),
    today,
  );
  expect(result.map((r) => r.stage)).toEqual(['Approved', 'Pending approval', 'Draft required']);
  expect(result[0].review).toContain('duplicate');
  expect(result[0].review).toContain('Bank verification');
});
it('scopes personal requests and counts expired reviews', () => {
  const rows = [
    emp,
    row('JoinCheck', {
      employee: 'e',
      joinStep: 'Orientation',
      deadline: '2026-01-01',
      verifiedThrough: '2026-12-01',
      milestoneStatus: 'Completed',
    }),
  ];
  expect(onboarding(rows, today, 'e')[0].status).toBe('Renew evidence');
  expect(onboarding(rows, today, 'other')).toEqual([]);
  expect(onboarding(rows, today)[0].overdueOrExpired).toBe('1');
});
it('detects repeats and missing time across outlets', () => {
  const issues = integrity(
    [emp, shift, shift, row('Duty', { ...shift.fields, outlet: 'Kitchen' })],
    today + 'T18:00',
  );
  expect(issues.map((x) => x.reason)).toEqual([
    'Repeated arrival',
    'Missing time · check leave or duty changes',
  ]);
});
it('checks independently calculated amounts even when history is missing', () => {
  expect(variances([run])[0].calculation).toBe('Balanced');
  expect(
    variances([
      run,
      {
        ...run,
        fields: { period: '2027-01' },
        lines: [{ ...line, details: { ...line.details, net: '96' } }],
      },
    ])[0],
  ).toMatchObject({ calculation: 'Investigate components', netChange: '1.00' });
});
it('conserves uneven department cents across employees', () => {
  const staff = ['Bar', 'Bar', 'Rooms'].flatMap((department, i) => [
    row('Employee', { department, number: String(i) }, String(i)),
    row('Time', { ...shift.fields, employee: String(i) }),
  ]);
  expect(
    allocate(
      staff,
      { distribution: 'Equal by department', outlet: 'Pool', period: '2026-12' },
      101,
    ).map((x) => x.details.share),
  ).toEqual(['0.26', '0.25', '0.50']);
  expect(rewards([run])[0].pointsResidual).toBe('5.00');
});
it('does not treat a receipt without independent verification as closed', () => {
  const calendar = row('Calendar', {
    authority: 'A',
    scheme: 'P',
    deadline: '2026-01-01',
    owner: 'QA',
  });
  expect(
    packets(
      [calendar, row('PortalReceipt', { calendar: calendar.id, response: 'Accepted' })],
      today,
    )[0].action,
  ).toBe('Escalate overdue');
});
it('exposes a duplicate live instruction and ledger mismatch', () => {
  const batch = row('Disburse', { run: run.id });
  const checks = assurance(
    [batch, batch, row('LedgerCheck', { period: '2026-12', net: '94', employerCost: '105' })],
    [run],
  );
  expect(checks[0].duplicates).toContain('Investigate');
  expect(checks[0].netDifference).toBe('1.00');
});
it('requires current independent evidence per department', () => {
  const rows = trials.map((trialArea) =>
    row('DepartmentTrial', {
      serviceTeam: 'Restaurant',
      trialArea,
      day: today,
      verifiedThrough: today,
      milestoneStatus: 'Completed',
    }),
  );
  expect(certification(rows, today)[0].status).toBe('Department checks complete');
  expect(certification(rows, '2027-01-01')[0].status).toBe('Pending');
});
