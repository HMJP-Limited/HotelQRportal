import { it, expect } from 'vitest';
import { onboarding, completeness, gates } from './operations344.js';
import { sandbox } from './rehearsal.js';
import { departmentFlows } from './management-accounts.js';
const today = '2026-12-31';
const invite = {
  kind: 'StaffInvite',
  id: 'test',
  decision: 'Approved',
  fields: { login: 'employee', verifiedThrough: today },
};
const fields = {
  inviteId: 'test',
  documentReference: 'ref',
  taxReference: 'ref',
  pensionReference: 'ref',
  bank: '1234',
};
it('restricts an invitation to one current employee submission', () => {
  expect(() => onboarding([invite], 'Starter', fields, 'employee', today)).not.toThrow();
  for (const [actor, date] of [
    ['other', today],
    ['employee', '2027-01-01'],
  ])
    expect(() => onboarding([invite], 'Starter', fields, actor, date)).toThrow();
  expect(() =>
    onboarding(
      [invite, { kind: 'Starter', fields, id: 'a' }],
      'Starter',
      fields,
      'employee',
      today,
    ),
  ).toThrow();
  expect(() => onboarding([invite], 'StaffInvite', invite.fields, 'hr', today)).toThrow();
  expect(
    completeness([{ kind: 'Employee', fields: { number: 'a' }, id: 'a' }], today)[0].missing,
  ).toContain('Bank');
});
it('preserves service pool kobo after exit and calculates pay scenarios', () => {
  const opts = { count: '6', months: '7', base: '180000', scenario: 'Success' };
  const rows = sandbox({
    ...opts,
    pool: '101',
    hours: '2',
    hourly: '500',
    holiday: '3000',
    unpaid: '1',
  });
  for (const month of ['01', '07'])
    expect(
      rows
        .filter((x) => x.period === '2026-' + month)
        .reduce((n, x) => n + Math.round(+x.serviceShare * 100), 0),
    ).toBe(10100);
  expect(rows[0].gross).not.toEqual(sandbox(opts)[0].gross);
  expect(() => sandbox({ ...opts, unpaid: '31' })).toThrow();
});
it('separates departmental receipts and reversals', () => {
  const entry = { location: 'Bar', debit: 'Cash', credit: 'Sales', n: '500' };
  expect(
    departmentFlows([
      entry,
      { ...entry, debit: 'Sales', credit: 'Cash', n: '200' },
      { ...entry, location: 'Cafe' },
    ]).map((x) => x.sales),
  ).toEqual(['3.00', '5.00']);
});
it('honours the newest approved pause and expiry', () => {
  const row = {
    kind: 'ReadinessGate',
    id: 'a',
    fields: { serviceTeam: 'Bar', activation: 'Live', verifiedThrough: today },
  };
  const matrix = [{ serviceTeam: 'Bar', status: 'Verified' }];
  expect(gates([row], matrix, today)[0].status).toBe('Live');
  expect(gates([row], [], today)[0].status).toBe('Review evidence');
  expect(gates([row], matrix, '2027-01-01')[0].status).toBe('Expired');
  expect(
    gates([{ ...row, fields: { ...row.fields, activation: 'Paused' } }, row], matrix, today).map(
      (x) => x.status,
    ),
  ).toEqual(['Paused']);
});
