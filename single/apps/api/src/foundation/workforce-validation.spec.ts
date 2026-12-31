import { it, expect } from 'vitest';
import {
  clockChecks,
  contractChecks,
  transferChecks,
  parallelChecks,
  filingChecks,
  independentChecks,
} from './workforce-validation.js';
import { validate } from './workforce-forms.js';
import type { Data } from './model.js';
const row = (kind: string, fields: Data, id = kind) => ({
  kind,
  fields,
  id,
  author: 'creator',
  reviewer: 'verifier',
  decision: 'Approved',
});
const period = '2026-12';
const amounts = {
  gross: '200',
  paye: '10',
  net: '170',
  employeePension: '15',
  otherDeductions: '5',
  employerCost: '230',
};
const run = {
  ...row('Run', { period }),
  lines: ['a', 'b'].map((employee) => ({ employee, number: employee, details: amounts })),
};
it('checks all seven models with paired overnight events, replays and stale signatures', () => {
  const results = clockChecks();
  expect(new Set(results.map((r) => r.model)).size).toBe(7);
  for (const r of results)
    expect(r).toMatchObject({
      overnightMinutes: '480',
      events: '2',
      drift: 'Expired event blocked',
      changedReplay: 'Conflict blocked',
      replay: 'Duplicate ignored',
    });
});
it('reserves uncertain results and accounts for duplicate callbacks exactly once', () => {
  const results = transferChecks();
  expect(results).toHaveLength(28);
  for (const r of results) {
    expect(r.reconciliation).toBe('Balanced');
    expect(r.reserved).toBe(['Timeout', 'Delayed'].includes(r.scenario) ? '1000.00' : '0.00');
    expect(r.debited).toBe(
      ['Duplicate callback', 'Cleared'].includes(r.scenario) ? '1000.00' : '0.00',
    );
  }
});
it('tracks unlinked staff, missing contracts and effective scales', () => {
  const staff = row('Employee', { number: '01', department: 'Bar', login: 'u' }, 'a');
  expect(contractChecks([staff], period + '-01')[0].action).toContain('terms');
  const rows = [
    staff,
    row('Grade', { code: 'A', title: 'New', start: '2027-01-01' }),
    row('Grade', { code: 'A', title: 'Active', start: '2026-01-01' }),
    row('Profile', { employee: 'a', verifiedThrough: '2027-01-01' }),
    row('Contract', { employee: 'a', grade: 'A', start: '2026-01-01', end: '2027-12-31' }),
  ];
  expect(contractChecks(rows, period + '-01')[0]).toMatchObject({
    scale: 'Active',
    action: 'Ready for review',
  });
});
it('detects offsetting net errors, missing staff and duplicate instructions', () => {
  const refs = ['a', 'b'].map((employee) =>
    row('ParallelLedger', { employee, period, ...amounts }),
  );
  expect(parallelChecks([run, ...refs])[0].componentDifferences).toBe('0');
  expect(parallelChecks([run, refs[0]])[0].missing).toBe('1');
  refs[0].fields.net = '160';
  refs[1].fields.net = '180';
  expect(parallelChecks([run, ...refs])[0]).toMatchObject({
    netDelta: '0.00',
    componentDifferences: '2',
  });
  expect(
    parallelChecks([{ ...run, lines: [...run.lines, run.lines[0]] }, ...refs])[0].duplicates,
  ).toBe('1');
});
it('links only the specified payroll month to filing amounts and evidence', () => {
  const fields = {
    scheme: 'PAYE',
    authority: 'State',
    owner: 'Team',
    reference: 'DEC',
    deadline: '2027-01-01',
  };
  validate('Calendar', fields);
  validate('Calendar', { ...fields, payPeriod: period });
  expect(() => validate('Calendar', { ...fields, payPeriod: '2026-13' })).toThrow();
  const rows = [
    run,
    row('FilingLayout', fields),
    row('PortalReceipt', { calendar: 'c', response: 'Accepted' }),
    row('Filing', { calendar: 'c', value: '19' }),
  ];
  expect(
    filingChecks([...rows, row('Calendar', { ...fields, payPeriod: '2026-11' }, 'c')])[0].action,
  ).toBe('Schedule missing');
  expect(
    filingChecks([...rows, row('Calendar', { ...fields, payPeriod: period }, 'c')])[0],
  ).toMatchObject({ difference: '1.00', action: 'Investigate filed amount' });
});
it('requires current, independently approved recovery evidence', () => {
  const proof = row('Acceptance', {
    trialArea: 'Backup restore',
    day: '2026-12-01',
    verifiedThrough: '2026-12-30',
    milestoneStatus: 'Completed',
    reference: 'TEST',
  });
  const check = (reviewer: string, day: string) =>
    independentChecks([{ ...proof, reviewer }], day).find(
      (r) => r.department === 'Property' && r.test === 'Backup restore',
    )?.action;
  expect(check('creator', '2026-12-30')).toContain('Independent');
  expect(check('second', '2026-12-31')).toContain('Renew');
  expect(check('second', '2026-12-30')).toBe('Verified');
});
