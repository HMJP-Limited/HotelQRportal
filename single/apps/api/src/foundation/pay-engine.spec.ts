import { describe, it, expect } from 'vitest';
import { annualTax, interval, payslip, type Entry } from './pay-engine.js';
import { reconcile } from './workforce.js';
import { validate } from './workforce-forms.js';
import type { Data } from './model.js';
const entry = (kind: string, fields: Data): Entry => ({ id: kind, kind, fields });
const salary = { basic: '180000', housing: '60000', transport: '30000', other: '30000' };
const start = '2026-01-01',
  employee = 'e';
const policy = {
  start,
  preview: 'Enabled',
  minimum: '70000',
  PAYE: 'Enabled',
  employeeRate: '8',
  employerRate: '10',
  'Employee pension': 'Enabled',
  'Employer pension': 'Enabled',
  'Employee health': 'Exempt',
  'Employer health': 'Exempt',
  NSITF: 'Enabled',
  ITF: 'Enabled',
  trainingRate: '1',
  compensationRate: '1',
};
const inputs = [
  entry('Policy', policy),
  entry('Grade', { ...salary, start, code: 'G5' }),
  entry('Contract', { employee, start, end: '2028-12-31', grade: 'G5' }),
  entry('Declaration', { employee, year: '2026', rent: '1200000', otherRelief: '0' }),
];
const preview = (extra: Entry[] = []) => payslip([...extra, ...inputs], employee, '2026-04');
describe('Nigeria monthly parallel payroll', () => {
  it.each([
    [800000, 0],
    [3000000, 330000],
    [12000000, 1950000],
    [25000000, 4680000],
    [50000000, 10430000],
    [51000000, 10680000],
  ])('tax on %i', (gross, tax) => {
    for (const delta of [-1, 0, 1]) expect(annualTax(gross * 100 + delta)).toBe(tax * 100);
  });
  it('reproduces the recalculated design example in kobo', () => {
    expect(preview()).toMatchObject({
      gross: '300000.00',
      employeePension: '21600.00',
      employerPension: '27000.00',
      rentRelief: '240000.00',
      annual: '348144.00',
      paye: '29012.00',
      net: '249388.00',
      employerCost: '333000.00',
    });
  });
  it('prorates grade changes and reverts a dated override', () => {
    const change = entry('Salary', {
      employee,
      start: '2026-04-11',
      end: '2026-04-30',
      ...salary,
      basic: '210000',
    });
    expect(preview([change]).gross).toBe('320000.00');
    expect(payslip([change, ...inputs], employee, '2026-05').gross).toBe('300000.00');
  });
  it('requires evidence for external tax and rejects a below-minimum employer-only share', () => {
    for (const props of [
      { ...policy, PAYE: 'External' },
      { ...policy, 'Employee pension': 'Exempt' },
      { ...policy, ITF: 'Unresolved' },
    ])
      expect(() => preview([entry('Policy', props)])).toThrow();
  });
  it('caps rent and validates date ranges', () => {
    const decl = entry('Declaration', {
      employee,
      year: '2026',
      rent: '5000000',
      otherRelief: '0',
    });
    expect(preview([decl]).rentRelief).toBe('500000.00');
    expect(() =>
      validate('Salary', { ...salary, employee, start, end: '2025-01-01', reference: 'x' }),
    ).toThrow();
  });
  it('checks night work', () => {
    const v = {
      arrival: '2026-01-01T22:00',
      departure: '2026-01-02T06:00',
      breakMinutes: '30',
      outlet: 'Bar',
      employee,
      reference: 'clock',
    };
    validate('Time', v);
    expect(interval(v).minutes).toBe(450);
    expect(() => interval({ ...v, breakMinutes: '480' })).toThrow();
  });
  it('matches the full provider population and amounts exactly', () => {
    const lines = [{ employee, number: 'H1', details: preview() }],
      csv = 'H1,300000,50612,249388,333000';
    reconcile(lines, csv);
    for (const incorrect of [
      csv + '\n' + csv,
      '',
      csv.replace('249388', '249388.01'),
      csv.replace('H1', 'H2'),
    ])
      expect(() => reconcile(lines, incorrect)).toThrow();
  });
});
