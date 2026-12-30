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
