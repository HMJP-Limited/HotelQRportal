import { describe, it, expect } from 'vitest';
import type { Data } from './model.js';
import { comparison } from './compliance.js';
import { verifyOpening, verifyProviderTotals, yearControls } from './payroll-controls.js';
import { expiryWatch } from './directory-review.js';
import { blockedPayment, livePayrollEnabled } from './payroll-pilot.js';
import { validateLeaveChange, leaveBalance } from './leave-accounting.js';
import { descriptor, validate } from './workforce-forms.js';
const employee = 'employee',
  period = '2026-03';
const e = (kind: string, fields: Data) => ({ kind, fields, id: kind });
const file = { id: employee, fields: { number: 'AB' }, kind: 'Employee' };
const amounts = {
  gross: '100',
  paye: '10',
  employeePension: '5',
  otherDeductions: '2.50',
  net: '82.50',
  employerCost: '110',
};
const evidence = { employee, period, reference: 'opening', ...amounts };
const details = { ...amounts, deductions: '17.50' };
const run = {
  ...e('Run', { period: '2026-04', reference: 'month' }),
  lines: [{ employee, number: 'AB', details }],
};
const opening = e('YearOpening', evidence);
const extra = e('Supplement', { ...evidence, period: '2026-04', reference: 'extra' });
const trial = [file, opening, extra, e('ParallelLedger', evidence)];
const today = '2027-01-01';
describe('Annual controls', () => {
  it('requires balanced, completed and non-overlapping opening evidence', () => {
    validate('YearOpening', evidence);
    verifyOpening('YearOpening', evidence, [run, extra], today);
    for (const rows of [[opening], [run], [extra]])
      expect(() =>
        verifyOpening('YearOpening', { ...evidence, period: '2026-04' }, rows, today),
      ).toThrow('precede');
    for (const k of ['Run', 'Supplement']) {
      expect(() => verifyOpening(k, evidence, [opening], today)).toThrow('covered');
      verifyOpening(k, { ...evidence, period: '2026-04' }, [opening], today);
      verifyOpening(k, { ...evidence, period: '2027-01' }, [opening], today);
    }
    expect(() => verifyOpening('YearOpening', evidence, [], '2026-03-01')).toThrow('completed');
    expect(() => verifyProviderTotals({ ...evidence, net: '82.51' })).toThrow();
    expect(() => verifyProviderTotals({ ...evidence, employerCost: '90' })).toThrow();
  });
  it('separates opening, off-cycle and monthly amounts, omitting comparison inputs', () => {
    const { sources, totals } = yearControls(trial, [run]);
    expect(sources.map((x) => x.source)).toEqual(['Opening through', 'Monthly', 'Off-cycle']);
    expect(totals).toMatchObject([
      {
        months: '1',
        supplements: '1',
        gross: '300.00',
        paye: '30.00',
        employeePension: '15.00',
        otherDeductions: '7.50',
        net: '247.50',
        employerCost: '330.00',
        check: 'Enter independent year totals',
      },
    ]);
    const f = { ...totals[0], employee, period: '2026-04', reference: 'approved' };
    expect(yearControls([e('YearCheck', f), ...trial], [run]).totals[0].check).toBe('Matched');
    expect(
      yearControls([e('YearCheck', { ...f, employerCost: '330.01' }), ...trial], [run]).totals[0]
        .check,
    ).toContain('employerCost -0.01');
    expect(
      yearControls(
        [e('YearCheck', f), ...trial, { ...extra, fields: { ...extra.fields, period: '2027-01' } }],
        [run],
      ).totals,
    ).toHaveLength(2);
  });
  it('requires six amounts on new independent checks and flags older comparisons', () => {
    const lines = run.lines;
    expect(comparison(lines, 'AB,100,10,5,2.50,82.50,110', true)[0].result).toBe('Matched');
    expect(comparison(lines, 'AB,100,10,5,2.51,82.50,109.99', true)[0]).toMatchObject({
      otherDeductionsVariance: '-0.01',
      employerCostVariance: '0.01',
      result: 'Review',
    });
    expect(comparison(lines, 'AB,100,10,5,82.50')[0].result).toBe('Review');
    expect(() => comparison(lines, 'AB,100,10,5,82.50', true)).toThrow();
    expect(() =>
      comparison(lines, 'AB,100,10,5,2.50,82.50,110\nAB,100,10,5,2.50,82.50,110', true),
    ).toThrow();
  });
});
describe('HR records and approval boundaries', () => {
  it('uses only the most recent evidence per subject and closes reminders on departure', () => {
    const doc = (documentType: string, verifiedThrough: string) =>
      e('Document', { employee, documentType, verifiedThrough });
    const docs = [
      file,
      doc('Retired', '2027-12-31'),
      doc('Retired', '2026-12-31'),
      doc('A', '2026-12-31'),
      doc('B', '2027-01-08'),
      doc('C', '2027-01-31'),
      doc('D', '2027-03-02'),
      doc('E', '2027-03-03'),
    ];
    expect(expiryWatch(docs, today).map((d) => d.priority)).toEqual([
      'Overdue',
      'Within 7 days',
      'Within 30 days',
      'Within 60 days',
    ]);
    expect(expiryWatch([e('Exit', { employee, day: '2026-12-31' }), ...docs], today)).toHaveLength(
      0,
    );
  });
  it('requires separate pension choices and a free-text welfare provider', () => {
    expect(descriptor('provider', 'Benefit').options).toBeUndefined();
    expect(descriptor('provider', 'FileProvider').options).toContain('PayPen');
  });
  it('accepts leave accrual only within service and prevents reopening a reconciled period', () => {
    const v = { employee, units: '0.25', period, leaveType: 'Annual' };
    const term = e('Contract', { employee, start: '2026-03-01', end: '2026-03-31' });
    validateLeaveChange('Accrual', v, [term], [], today);
    for (const rows of [
      [],
      [term, e('Accrual', v)],
      [term, e('Exit', { employee, day: '2026-02-28' })],
    ])
      expect(() => validateLeaveChange('Accrual', v, rows, [], today)).toThrow();
    const leave = e('Leave', { ...v, start: '2026-03-30', end: '2026-04-02' });
    expect(() =>
      validateLeaveChange(
        'CancelLeave',
        { employee, leaveId: 'Leave' },
        [leave],
        ['2026-04'],
        today,
      ),
    ).toThrow();
    expect(() =>
      validateLeaveChange('Leave', { ...leave.fields, leaveType: 'Unpaid' }, [], [], today),
    ).toThrow('spans payroll months');
    expect(
      leaveBalance([e('Balance', v), e('Accrual', v), leave, e('Request', v)], employee, 'Annual'),
    ).toBe(25);
  });
  it('keeps the pilot active and denies every salary or bank-file route', () => {
    expect(livePayrollEnabled()).toBe(false);
    for (const k of [
      'Disburse',
      'ExtraTransfer',
      'ReplaceTransfer',
      'Liquidity',
      'PayoutPolicy',
      'TransferWindow',
      'Exchange',
    ])
      expect(blockedPayment(k, { activation: 'Live', channel: 'Bank' })).toBe(true);
    expect(blockedPayment('PayoutPolicy', { activation: 'Paused' })).toBe(false);
    expect(blockedPayment('Exchange', { channel: 'Ledger' })).toBe(false);
  });
});

import { payrollCoverage } from './payroll-controls.js';
it('ties starters, leavers, contractors and unmatched payees to the preview population', () => {
  const month = '2026-04';
  const terms = e('Contract', { employee, start: '2026-04-30', end: '2026-06-30' });
  const coverage = (...r: ReturnType<typeof e>[]) => payrollCoverage([file, ...r], month, run)[0];
  expect(payrollCoverage([file], month)[0].next).toContain('Supply contract');
  expect(coverage(terms).eligibility).toBe('Eligible');
  expect(coverage(terms).next).toContain('Verify absence');
  expect(coverage(terms, e('Exit', { employee, day: '2026-03-31' })).next).toContain(
    'unexpected pay',
  );
  expect(payrollCoverage([file, terms], '2026-03')[0].eligibility).toBe('Outside contract');
  expect(
    payrollCoverage([{ ...file, fields: { number: 'A', employment: 'Agency' } }], month)[0].next,
  ).toBe('Excluded');
  expect(payrollCoverage([file, terms], month, { ...run, lines: [] })[0].next).toContain(
    'Missing from preview',
  );
  expect(payrollCoverage([], month, run)[0].eligibility).toBe('Unknown employee');
});
