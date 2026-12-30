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
