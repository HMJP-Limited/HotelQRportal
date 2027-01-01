import { it, expect } from 'vitest';
import type { Data } from './model.js';
const row = (kind: string, fields: Data = {}, id = 'e') => ({ kind, id, fields });
import { launchSteps } from './workforce-launch.js';
it('keeps incomplete setup blocked and reopens expired checks', () => {
  const a = [
    row('LaunchStep', {
      launchTask: 'Opening balances',
      verifiedThrough: '2026-01-01',
      milestoneStatus: 'Completed',
    }),
  ];
  expect(launchSteps(a, '2026-01-01')[5].next).toBe('Review source records');
  a.push(row('OpeningTrial'));
  expect(launchSteps(a, '2026-01-01')[5].next).toBe('Complete');
  expect(launchSteps(a, '2026-01-02')[5].progress).toBe('0%');
});
import { personnelHistory } from './workforce-launch.js';
it('shows promotions with file evidence without disclosing pay or bank fields', () => {
  const history = personnelHistory(
    [
      row('Employee', { number: '1', legalName: 'Ada' }),
      row('FileReview', { employee: 'e', day: '2026-01-01', verifiedThrough: '2026-05-01' }),
      row('Bank', { employee: 'e', account: 'Private' }),
    ],
    '2026-06-01',
  );
  expect(history).toHaveLength(2);
  expect(history[1].next).toMatch(/Expired/);
  expect(JSON.stringify(history)).not.toContain('Private');
});
import { shiftLoad } from './workforce-launch.js';
it('counts weekend nights and flags missing attendance', () => {
  const r = shiftLoad(
    [
      row('Employee'),
      row('Duty', {
        employee: 'e',
        arrival: '2026-12-26T22:00',
        departure: '2026-12-27T06:00',
        reference: 'W',
      }),
    ],
    '2026-12-28',
  )[0];
  expect([r.weekends, r.nights, r.unmatched]).toEqual(['1', '1', '1']);
});
import { comparePeriod } from './workforce-launch.js';
it('detects missing people even with zero aggregate variance across a year', () => {
  const periods = Array.from({ length: 12 }, (_, i) => ({
    period: '2026-' + String(i + 1).padStart(2, '0'),
  }));
  const r = comparePeriod(
    periods.flatMap((f) => [
      row('ParallelLedger', { ...f, employee: 'a', net: '10' }),
      { ...row('Run', f), lines: [{ employee: 'b', number: '2', details: { net: '10' } }] },
    ]),
  );
  expect(r).toHaveLength(12);
  expect(r.every((x) => x.exceptions === '2' && x.netVariance === '0.00')).toBe(true);
});
import { myAgenda } from './workforce-launch.js';
it('prevents private agenda leakage and excludes expired duties', () => {
  const d = { employee: 'e', arrival: '2026-01-02T08:00', departure: '2026-01-02T17:00' };
  const a = [row('Duty', d), row('Duty', { ...d, employee: 'b' }), row('Bank', d)];
  expect(myAgenda(a, 'e', '2026-01-02')).toHaveLength(1);
  expect(myAgenda(a, 'e', '2026-01-03')).toEqual([]);
});
import { departmentScores } from './workforce-launch.js';
it('scores time and sales in opposite directions', () => {
  const data = ['Sales', 'Service minutes'].map((serviceMetric) =>
    row('DepartmentResult', { units: '8', goalUnits: '10', serviceMetric, owner: 'Lead' }),
  );
  expect(departmentScores(data).map((s) => s.next)).toEqual(['Review with Lead', 'Complete']);
});
import { ledgerBridge } from './workforce-launch.js';
it('keeps a year open on a net difference even when expense agrees', () => {
  const period = '2026-03';
  const b = ledgerBridge(
    [row('LedgerCheck', { period, net: '5', employerCost: '10' })],
    [
      {
        ...row('Run', { period }),
        lines: [{ employee: 'e', number: '1', details: { net: '6', employerCost: '10' } }],
      },
    ],
  );
  expect(b[0].next).toContain('Investigate');
  expect(b[1].next).toBe('Open year');
});
import { controlExceptions } from './workforce-launch.js';
it('surfaces conflicting approvals and duplicate salary lines without exposing account details', () => {
  const line = { employee: 'x', number: '7', details: { account: 'private' } };
  const a = controlExceptions(
    [],
    [{ ...row('Run', { period: '2026-02' }), author: 'a', reviewer: 'a', lines: [line, line] }],
    '2026-02-03',
  );
  expect(a[1].flags).toContain('Repeated');
  expect(a[0].flags).toContain('conflict');
  expect(JSON.stringify(a)).not.toContain('private');
});
import { devices, verifyPunch } from './clock-punch.js';
import { vi } from 'vitest';
import { createHmac } from 'node:crypto';
it.each(devices)('checks signed offline replay, delay and reordering for %s', (model) => {
  const key = 'sample-'.repeat(6);
  vi.stubEnv('LADYLYNX_CLOCKS', JSON.stringify({ demo: { door: key } }));
  try {
    const sign = (direction: string, at: string, timestamp = Date.now()) => {
      const payload = [direction, model, 'T001', at, direction, 0, 'Bar'];
      return {
        hotel: 'demo',
        device: 'door',
        timestamp,
        eventId: direction,
        model,
        number: 'T001',
        at,
        direction,
        breakMinutes: 0,
        outlet: 'Bar',
        signature: createHmac('sha256', key)
          .update(JSON.stringify(['punch-v1', 'demo', 'door', timestamp, ...payload]))
          .digest('hex'),
      };
    };
    const start = '2026-01-01T08:00',
      end = '2026-01-01T17:00';
    const events = [sign('OUT', end), sign('IN', start), sign('OUT', end)].map(verifyPunch);
    expect(new Set(events.map((x) => x.id)).size).toBe(2);
    expect(events[0].digest).toBe(events[2].digest);
    expect(() => verifyPunch(sign('IN', start, Date.now() - 310000))).toThrow();
    expect(() => verifyPunch({ ...sign('IN', start), at: '' })).toThrow();
  } finally {
    vi.unstubAllEnvs();
  }
});
import { acceptance } from './workforce-launch.js';
it('requires current dated evidence for every role rehearsal', () => {
  const a = acceptance(
    [
      row('Acceptance', {
        trialArea: 'Backup restore',
        day: '2026-04-29',
        milestoneStatus: 'Completed',
        verifiedThrough: '2026-04-30',
      }),
    ],
    '2026-04-30',
  );
  expect(a.filter((s) => s.next === 'Complete')).toHaveLength(1);
});
it('includes approved qualification and equipment evidence in the file', () => {
  const a = personnelHistory(
    [
      row('Employee', { number: '1', legalName: 'A' }),
      row('QualificationRecord', { employee: 'e', qualification: 'HND' }),
      row('Custody', { employee: 'e', movement: 'Return', assetType: 'Uniform' }),
    ],
    '2026-12-30',
  );
  expect(a.map((r) => r.record)).toEqual(expect.arrayContaining(['HND', 'Return']));
});
it('invalidates the launch check when a reviewer grant is revoked', () => {
  const grants = ['a', 'b'].map((assignment) =>
    row('Grant', { assignment, duty: 'review', action: 'Grant' }),
  );
  const v = [
    row('LaunchStep', {
      launchTask: 'Independent approval routing',
      verifiedThrough: '2027-01-01',
      milestoneStatus: 'Completed',
    }),
    ...grants,
  ];
  const members = grants.map(({ fields: { assignment } }) => ({
    assignment,
    id: assignment,
    name: 'Reviewer',
    role: 'accountant',
    duty: null,
    outlet: null,
  }));
  expect(
    launchSteps(
      v,
      '2026-12-30',
      members.map((m) => ({ ...m, id: 'one' })),
    )[6].next,
  ).toBe('Review source records');
  expect(
    launchSteps(
      v,
      '2026-12-30',
      members.map((m) => ({ ...m, duty: 'Payroll' })),
    )[6].next,
  ).toBe('Review source records');
  expect(launchSteps(v, '2026-12-30', members)[6].next).toBe('Complete');
  expect(
    launchSteps(
      [row('Grant', { assignment: 'a', duty: 'review', action: 'Revoke' }), ...v],
      '2026-12-30',
      members,
    )[6].next,
  ).not.toBe('Complete');
});

it('requires a current reviewed explanation for each unlinked account at launch', () => {
  const account = (id: string) => ({
    id,
    name: 'Test',
    assignment: id,
    role: 'accountant',
    duty: null,
    outlet: null,
  });
  const staff = [account('in'), account('out')];
  const inputs = [
    row('Employee', { login: 'in', number: 'X' }),
    row('LaunchStep', {
      launchTask: 'Staff import and login matching',
      verifiedThrough: '2027-12-31',
      milestoneStatus: 'Completed',
    }),
  ];
  expect(launchSteps(inputs, '2027-01-01', staff)[2].next).toBe('Review source records');
  inputs.push(row('StaffExclusion', { login: 'out', verifiedThrough: '2027-01-01' }));
  expect(launchSteps(inputs, '2027-01-01', staff)[2].next).toBe('Complete');
  expect(launchSteps(inputs, '2027-01-02', staff)[2].next).toBe('Review source records');
});
