import { correction } from './review364.js';
import { estimate } from './payroll-lab.js';
import { describe, it, expect } from 'vitest';
import { annualTax, interval, payslip, type Entry } from './pay-engine.js';
import { accumulate, payrollCsv } from './people-output.js';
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

it('uses external cumulative figures only with provider mode and checks credits', () => {
  const evidence = entry('Cumulative', {
    employee,
    period: '2026-04',
    liability: '14500.02',
    withheld: '12000.01',
  });
  const config = entry('Policy', { ...policy, PAYE: 'External' });
  expect(preview([config, evidence]).paye).toBe('2500.01');
  expect(() => preview([evidence])).toThrow('External');
  expect(() =>
    preview([config, entry('Cumulative', { ...evidence.fields, withheld: '16000' })]),
  ).toThrow('credits');
});
it('keeps kobo exact, resets totals by tax year and never mutates snapshots', () => {
  const line = {
    gross: '1.05',
    net: '0.95',
    paye: '0.01',
    employeePension: '0.09',
    deductions: '0.10',
  };
  const entries = ['2026-12', '2027-01', '2026-11'].map((period) => ({ ...line, period }));
  expect(accumulate(entries).map((x) => x.ytdNet)).toEqual(['0.95', '1.90', '0.95']);
  expect(entries[0]).not.toHaveProperty('ytdNet');
});
it('stops a journal with unmatched net pay', () => {
  const details = { ...preview(), net: '0.01' };
  expect(() => payrollCsv('Journal', '2026-04', [{ number: 'X', details }])).toThrow('balance');
});
it('handles prior arrears and recoveries in the target month only', () => {
  const fields = { period: '2026-04', employee, value: '1000' };
  const revisions = [
    entry('Correction', { ...fields, treatment: 'Arrears' }),
    entry('Correction', { ...fields, treatment: 'Recovery' }),
  ];
  expect(correction(inputs, revisions[0].fields).find((x) => x.metric === 'gross')?.change).toBe(
    '1000.00',
  );
  expect(correction(inputs, revisions[1].fields).find((x) => x.metric === 'net')?.change).toBe(
    '-1000.00',
  );
  expect(preview(revisions)).toMatchObject({ gross: '301000.00', recovery: '1000.00' });
  expect(payslip([...revisions, ...inputs], employee, '2026-05').gross).toBe('300000.00');
});

import { repayments } from './pay-engine.js';
import { exchangeDuties, premiums, rosterReport } from './rota.js';
it('allocates instalments across December without losing a kobo', () => {
  const plan = repayments([
    entry('Loan', { employee, reference: 'L', value: '1000' }),
    entry('Schedule', { employee, loanRef: 'L', period: '2026-12', units: '3' }),
  ]);
  expect(plan.map((x) => [x.period, x.instalment])).toEqual([
    ['2026-12', '333.33'],
    ['2027-01', '333.34'],
    ['2027-02', '333.33'],
  ]);
  expect(plan[2].scheduledBalance).toBe('0.00');
});
it('exchanges overlapping duties together and rejects a conflict with leave', () => {
  const job = {
    arrival: '2026-12-01T08:00',
    departure: '2026-12-01T16:00',
    breakMinutes: '30',
    outlet: 'Lobby',
  };
  const rows = ['a', 'b'].flatMap((employee) => [
    entry('Contract', { employee, start, end: '2027-01-01' }),
    entry('Duty', { ...job, employee, reference: employee }),
  ]);
  const v = { dutyRef: 'a', secondDuty: 'b', reference: 'both' };
  expect(exchangeDuties(v, rows, start).map((x) => x.employee)).toEqual(['b', 'a']);
  expect(() =>
    exchangeDuties(
      v,
      [...rows, entry('Leave', { employee: 'a', start: '2026-12-01', end: '2026-12-02' })],
      start,
    ),
  ).toThrow();
  expect(
    rosterReport(
      [...rows, entry('Time', { ...job, employee: 'b', arrival: '2026-12-01T08:15' })],
      '2026-12-02',
    ).map((x) => x.attendance),
  ).toEqual(['Absent', 'Late']);
});
it('stacks holiday and overnight premiums, suppressing only manual overtime', () => {
  const rows = [
    entry('Premium', {
      start,
      minutes: '420',
      extraRate: '10',
      holidayRate: '20',
      nightRate: '5',
      outlet: 'A',
    }),
    entry('Time', {
      employee,
      arrival: '2026-04-01T22:00',
      departure: '2026-04-02T06:00',
      breakMinutes: '0',
      outlet: 'A',
    }),
    entry('Holiday', { day: '2026-04-02' }),
  ];
  expect(premiums(rows, employee, '2026-04')).toEqual({
    weekendPay: 0,
    splitPay: 0,
    overtime: 1000,
    holiday: 12000,
    night: 4000,
  });
  expect(
    premiums([...rows, entry('Overtime', { work: 'Time' })], employee, '2026-04').overtime,
  ).toBe(0);
});
it('projects gross and net targets without changing the ledger', () => {
  const gross = estimate(inputs, { period: '2026-04', employee, target: 'Gross', value: '320000' });
  expect(gross.additionalBonus).toBe('20000.00');
  expect(
    estimate(inputs, { period: '2026-04', employee, target: 'Net', value: gross.net }).net,
  ).toBe(gross.net);
  expect(inputs).toHaveLength(4);
});
it('applies anniversary steps and excludes unpaid days only under a policy', () => {
  const rows = [
    entry('StepPolicy', { grade: 'G5', percent: '10', start, unpaidRule: 'Prorate' }),
    entry('Declaration', { ...inputs[3].fields, year: '2027' }),
    ...inputs,
  ];
  expect(payslip(rows, employee, '2027-04')).toMatchObject({ gross: '330000.00' });
  expect(
    payslip(
      [
        entry('Leave', { employee, start: '2027-04-02', end: '2027-04-02', leaveType: 'Unpaid' }),
        ...rows,
      ],
      employee,
      '2027-04',
    ),
  ).toMatchObject({ gross: '319000.00', paidDays: '29' });
});
it('honours recurring instruction stop month, work rates and payroll arithmetic over a year', () => {
  const allowance = entry('Recurring', {
    employee,
    start,
    end: '2026-12-31',
    value: '12000',
    category: 'Transport allowance',
    reference: 'rent',
  });
  const stop = entry('StopRecurring', { employee, period: '2026-07', originalRef: 'rent' });
  for (let m = 1; m <= 12; m++) {
    const period = '2026-' + String(m).padStart(2, '0');
    const slip: Data = payslip(
      [
        ...inputs,
        allowance,
        stop,
        entry('WorkRate', { employee, period, units: '2.50', hourlyRate: '1500' }),
      ],
      employee,
      period,
    );
    expect(slip.gross).toBe(m <= 6 ? '315750.00' : '303750.00');
    expect(+slip.net + +slip.deductions).toBeCloseTo(+slip.gross, 2);
  }
});

it('credits confirmed period net once and leaves the monthly gross unchanged', () => {
  const base = preview();
  const changed = preview([
    entry('CycleReceipt', { employee, period: '2026-04', value: '12000' }),
    entry('CycleReceipt', { employee, period: '2026-03', value: '9000' }),
  ]);
  expect(changed.gross).toBe(base.gross);
  expect(+base.net - +changed.net).toBe(12000);
  expect(changed.paidPeriods).toBe('12000.00');
});
it('rehearses a year of synthetic staff without dispatching or posting', () => {
  for (let n = 1; n <= 8; n++) {
    const id = 'sample-' + n;
    const fixture = inputs.map((e) =>
      e.fields.employee ? { ...e, fields: { ...e.fields, employee: id } } : e,
    );
    for (let month = 1; month <= 12; month++) {
      const p = payslip(fixture, id, '2026-' + String(month).padStart(2, '0'));
      expect(Math.round(+p.net * 100) + Math.round(+p.deductions * 100)).toBe(30000000);
    }
  }
});

describe('January staff and payroll review cases', () => {
  const leave = {
    employee,
    start: '2026-04-03',
    end: '2026-04-06',
    leaveType: 'Unpaid',
    units: '2',
  };
  const step = (unpaidRule = 'Prorate') =>
    entry('StepPolicy', { grade: 'G5', percent: '0', start, unpaidRule });
  it.each([
    ['Prorate', '2', '280000.00', '2'],
    ['Prorate', '1.5', '285000.00', '1.5'],
    ['Review only', '2', '300000.00', '0'],
    ['Calendar dates', '2', '260000.00', '4'],
  ])('calculates %s for %s working days', (policy, units, gross, unpaidDays) => {
    expect(preview([step(policy), entry('Leave', { ...leave, units })])).toMatchObject({
      gross,
      unpaidDays,
      calendarDays: '30',
      leaveBasis: policy,
    });
  });
  it('will not guess when the pay rate changes in an unpaid interval', () => {
    const change = entry('Salary', { employee, start: '2026-04-06', ...salary, basic: '210000' });
    expect(() => preview([step(), change, entry('Leave', leave)])).toThrow('exact unpaid');
    expect(
      preview([step(), change, entry('Leave', { ...leave, leaveDates: '2026-04-03,2026-04-06' })])
        .gross,
    ).toBe('304000.00');
    expect(preview([step('Review only'), change, entry('Leave', leave)]).gross).toBe('325000.00');
  });
  it.each([
    '2026-04-03,2026-04-03',
    '2026-04-03=1.5,2026-04-06=0.5',
    '2026-04-03,2026-04-07',
    '2026-04-03',
    '2026-04-31',
    '2026-04-06=0.799',
  ])('rejects invalid breakdown %s', (leaveDates) => {
    expect(() => preview([step(), entry('Leave', { ...leave, leaveDates })])).toThrow();
  });
  it('allocates fractions once across months and checks component rounding', () => {
    const f = { ...leave, start: '2026-04-29', end: '2026-05-03', units: '1.50' };
    expect(() => preview([step(), entry('Leave', f)])).toThrow('across payroll months');
    const rows = [
      step(),
      entry('Leave', { ...f, leaveDates: '2026-04-30=0.50,2026-05-02' }),
      ...inputs,
    ];
    expect(payslip(rows, employee, '2026-04')).toMatchObject({
      unpaidDays: '0.5',
      gross: '295000.00',
    });
    expect(payslip(rows, employee, '2026-05')).toMatchObject({
      unpaidDays: '1',
      paidDays: '30',
      calendarDays: '31',
      gross: '290322.59',
    });
  });
  it('holds a fully unpaid month for independent review', () => {
    expect(() =>
      preview([
        step(),
        entry('Leave', { ...leave, start: '2026-04-01', end: '2026-04-30', units: '30' }),
      ]),
    ).toThrow('Entire period unpaid');
  });
  it('counts leap days and retains the arrival month for overnight work', () => {
    const time = {
      employee,
      arrival: '2026-04-30T22:00',
      departure: '2026-05-01T06:00',
      breakMinutes: '30',
    };
    expect(() => interval({ ...time, breakMinutes: '-1' })).toThrow();
    const records = [...inputs, entry('Time', time)];
    expect(payslip(records, employee, '2026-04')).toMatchObject({
      timeBasis: 'Arrival month',
      approvedMinutes: '450',
    });
    expect(payslip(records, employee, '2026-05').approvedMinutes).toBe('0');
    expect(
      payslip(
        [entry('Declaration', { ...inputs[3].fields, year: '2028' }), ...inputs],
        employee,
        '2028-02',
      ),
    ).toMatchObject({ paidDays: '29', calendarDays: '29', gross: '300000.00' });
  });
  it('identifies effective PAYE bands and the exact approval of a fictional table', () => {
    const rows = [entry('Declaration', { ...inputs[3].fields, year: '2027' }), ...inputs];
    const base = payslip(rows, employee, '2027-01');
    const table = {
      ...entry('TaxTable', { start: '2027-01-01', instructions: '800000,0\nunlimited,10' }),
      id: 'trial',
      decided: new Date('2026-12-03T13:00:00Z'),
    };
    const next = payslip([table, ...rows], employee, '2027-01');
    expect(base).toMatchObject({
      paye: '29012.00',
      taxSource: 'baseline-2026-v1',
      taxYear: '2027',
    });
    expect(next).toMatchObject({
      paye: '19173.33',
      taxSource: 'trial',
      taxYear: '2027',
      taxEffective: '2027-01-01',
      taxApprovedOn: table.decided.toISOString(),
    });
    expect(next.ruleVersion).not.toBe(base.ruleVersion);
    expect(preview([table]).taxSource).toBe(base.taxSource);
  });
  it('does not allow netting errors across employees or using only totals', () => {
    const rows = ['A', 'B'].map((number) => ({ employee: number, number, details: preview() }));
    expect(() => reconcile(rows, 'CONTROL,600000,101224,498776,666000')).toThrow('each employee');
    expect(() =>
      reconcile(rows, 'A,300000,50612,249387,333000\nB,300000,50612,249389,333000'),
    ).toThrow();
    expect(() => reconcile([rows[0], rows[0]], 'A,300000,50612,249388,333000')).toThrow();
    expect(() => reconcile([], '')).toThrow();
  });
});

describe('Benefit valuations and authorised limits', () => {
  const benefit = (benefitBasis: string) =>
    entry('BenefitValue', { employee, period: '2026-04', value: '10000', benefitBasis });
  it('keeps approved non-cash value out of cash earnings and pension', () => {
    const base = preview(),
      exempt = preview([benefit('Documented exemption')]);
    expect(exempt).toMatchObject({ nonCash: '10000.00', taxableBenefit: '0.00', net: base.net });
    expect(preview([benefit('Include in PAYE estimate')])).toMatchObject({
      gross: base.gross,
      employeePension: base.employeePension,
      employerCost: base.employerCost,
      taxableBenefit: '10000.00',
      paye: '30812.00',
    });
    expect(() => preview([benefit('Included by provider')])).toThrow('external PAYE');
    const external = [
      entry('Policy', { ...policy, PAYE: 'External' }),
      entry('External', { employee, period: '2026-04', scheme: 'PAYE', value: '4500' }),
    ];
    expect(preview([...external, benefit('Included by provider')]).paye).toBe('4500.00');
    expect(() => preview([...external, benefit('Include in PAYE estimate')])).toThrow(
      'provider treatment',
    );
  });
  it.each([
    ['Loan', 'Loans'],
    ['Advance', 'Advances'],
    ['Welfare', 'Welfare'],
    ['Dues', 'Dues'],
  ])('applies %s limits to the kobo', (category, recoveryClass) => {
    const limit = entry('RecoveryLimit', { recoveryClass, percent: '1', start, end: '2026-04-30' });
    const debit = (value: string) =>
      entry('Adjustment', { employee, period: '2026-04', category, value });
    expect(preview([limit, debit('3000')]).recovery).toBe('3000.00');
    expect(() => preview([limit, debit('3000.01')])).toThrow('recovery limit');
    expect(() => preview([limit, debit('2000'), debit('1100')])).toThrow();
  });
  it('counts recoveries, prior pay and scheme deductions against configured caps', () => {
    for (const [recoveryClass, kind] of [
      ['Corrections', 'Correction'],
      ['Staff purchases', 'StaffPurchase'],
      ['Total deductions', 'CycleReceipt'],
    ]) {
      const limit = entry('RecoveryLimit', {
        recoveryClass,
        percent: '0',
        start,
        end: '2026-04-30',
      });
      const debit = entry(kind, {
        employee,
        treatment: 'Recovery',
        period: '2026-04',
        value: '0.01',
      });
      expect(() => preview([limit, debit])).toThrow('recovery limit');
      expect(
        preview([{ ...limit, fields: { ...limit.fields, end: '2026-03-31' } }, debit]).recovery,
      ).toBe('0.01');
    }
  });
});
