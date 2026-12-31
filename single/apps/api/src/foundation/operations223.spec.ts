import { it, expect } from 'vitest';
import type { Data } from './model.js';
const row = (kind: string, fields: Data = {}, id = 'e') => ({ kind, id, fields });
import { induction } from './workforce-operations.js';
it('reopens expired onboarding evidence and respects the latest check', () => {
  const v = {
    employee: 'e',
    joinStep: 'Guarantor',
    verifiedThrough: '2026-01-01',
    milestoneStatus: 'Completed',
  };
  const a = [row('Employee'), row('JoinCheck', v)];
  expect(induction(a, v.verifiedThrough)[0].next).not.toContain('Guarantor');
  expect(induction(a, '2026-02-01')[0].next).toContain('Guarantor');
});
import { forecastDemand } from './workforce-operations.js';
import { rotaCheck } from './rota.js';
it('projects same weekday staffing and prevents overnight rest violations', () => {
  const a = [
    row('Staffing', { day: '2026-01-01', units: '3', outlet: 'A' }),
    row('RestRule', { minutes: '480', outlet: 'A' }),
    row('Contract', { employee: 'e', start: '2026-01-01', end: '2026-02-01' }),
    row('Duty', {
      reference: 'a',
      employee: 'e',
      arrival: '2026-01-07T23:00',
      departure: '2026-01-08T04:00',
    }),
  ];
  expect(forecastDemand(a, '2026-01-07')[0].forecast).toBe('3');
  expect(() =>
    rotaCheck(
      'Duty',
      {
        reference: 'b',
        employee: 'e',
        outlet: 'A',
        arrival: '2026-01-08T09:00',
        departure: '2026-01-08T15:00',
        breakMinutes: '30',
      },
      a,
      '2026-01-01',
    ),
  ).toThrow(/rest/i);
});
import { parallelLedger } from './workforce-operations.js';
it('flags offsetting one-kobo differences even when net agrees', () => {
  const f = {
    employee: 'e',
    period: '2026-06',
    gross: '10',
    net: '9',
    deductions: '1',
    otherDeductions: '0',
    paye: '1',
    employeePension: '0',
    employerCost: '10',
  };
  expect(
    parallelLedger([
      row('ParallelLedger', f),
      {
        ...row('Run', f),
        lines: [
          { employee: 'e', number: 'A', details: { ...f, paye: '0.99', employeePension: '0.01' } },
        ],
      },
    ])[0].check,
  ).toBe('paye, employeePension');
});
import { myChanges } from './workforce-operations.js';
it('compares private statements in order without exporting hidden fields', () => {
  const a = { gross: '30', deductions: '2', net: '28', period: '2026-02', secret: 'private' };
  const result = myChanges([a, { ...a, period: '2026-01', net: '29' }]);
  expect(result[0].netChange).toBe('-1.00');
  expect(result[0]).not.toHaveProperty('secret');
});
import { teamProductivity } from './workforce-operations.js';
it('ranks only comparable outlet measures', () => {
  const f = { outlet: 'A', period: '2026-01', measure: 'Rooms', units: '5', goalUnits: '10' };
  const r = teamProductivity([
    row('HotelOutput', f),
    row('HotelOutput', { ...f, units: '9' }),
    row('HotelOutput', { ...f, units: '50', outlet: 'B' }),
  ]);
  expect(r[1]).toMatchObject({ rank: '2', teamMean: '7.00', attainment: '50.0%' });
});
import { departmentBudget } from './workforce-operations.js';
it('does not assume a missing payroll is zero', () => {
  const rows = [
    row('Employee', { department: 'A' }),
    row('CostCentre', { period: '2026-06', department: 'A', value: '45', budget: '50' }),
  ];
  expect(departmentBudget(rows, [])[0].actual).toBe('—');
  expect(
    departmentBudget(rows, [
      {
        ...row('Run', { period: '2026-06' }),
        lines: [{ employee: 'e', number: 'A', details: { employerCost: '7' } }],
      },
    ])[0].remaining,
  ).toBe('-2.00');
});
import { filingActions } from './workforce-operations.js';
it('keeps rejection visible regardless of calendar date', () => {
  const a = [row('Calendar', { deadline: '2026-10-01' })];
  expect(filingActions(a, '2026-10-02')[0].next).toContain('overdue');
  expect(
    filingActions(
      [...a, row('PortalReceipt', { calendar: 'e', response: 'Rejected' })],
      '2026-09-01',
    )[0].next,
  ).toBe('Resolve rejection');
});
import { payAnomalies } from './workforce-operations.js';
it('flags duplicate and missing employees without disclosing bank details', () => {
  const l = { employee: 'e', number: 'N', details: { gross: '50' } };
  const a = payAnomalies([{ ...row('Run', { period: '2026-01' }), lines: [l, l] }]);
  expect(a[0].flags).toContain('Duplicate');
  expect(a[0].flags).toContain('Missing employee');
});
import { monthlyReadiness } from './workforce-operations.js';
it('uses distinct contract holders and prior payroll cost without double counting renewals', () => {
  const c = row('Contract', { employee: 'e', start: '2026-01-01', end: '2026-12-31' });
  expect(
    monthlyReadiness(
      [c, c],
      [
        {
          ...row('Run', { period: '2026-03' }),
          lines: [{ employee: 'e', number: 'X', details: { employerCost: '30' } }],
        },
      ],
      '2026-04',
    )[0],
  ).toMatchObject({ active: '1', estimatedCost: '30.00', left: '0' });
  expect(
    monthlyReadiness([c, row('Exit', { employee: 'e', day: '2026-04-03' })], [], '2026-04')[0].left,
  ).toBe('1');
});
