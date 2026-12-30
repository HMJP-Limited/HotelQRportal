import { expect, it } from 'vitest';
import { fileReview } from './workforce-controls.js';
const r = (kind: string, fields: Record<string, string>, id = kind) => ({ id, kind, fields });
const today = '2026-12-30';
it('matches Nigerian contact formats privately and uses the latest correction', () => {
  const files = [
    r('Employee', { number: '1', contact: '08012345678' }, 'a'),
    r('Employee', { number: '2', contact: '+234 8012345678' }, 'b'),
  ];
  expect(fileReview(files, today)[0].possibleDuplicates).toBe('2');
  expect(
    fileReview([r('Profile', { employee: 'b', contact: '08012345677' }), ...files], today)[0]
      .possibleDuplicates,
  ).toBe('None');
});
import { coverage } from './workforce-controls.js';

it('counts distinct starts for targets and carries overnight coverage forward', () => {
  const result = coverage(
    [
      r('Staffing', { day: today, outlet: 'a', units: '1' }),
      r('Duty', {
        arrival: '2026-12-29T23:00',
        departure: today + 'T02:00',
        employee: '1',
        outlet: 'a',
        reference: 'd',
      }),
    ],
    today,
    today,
  );
  expect(result[0]).toMatchObject({
    shortfall: '1',
    hourlyFromMidnight: expect.stringMatching(/^1 1 0/),
  });
});
import { timeQueue } from './workforce-controls.js';

it('queues a completed shift immediately and rejects a shared interval', () => {
  const d = {
    arrival: today + 'T08:00',
    departure: today + 'T12:00',
    breakMinutes: '0',
    outlet: 'a',
    employee: 'a',
    reference: '1',
  };
  const items = [r('Duty', d), r('Time', { ...d, departure: today + 'T16:00' })];
  expect(timeQueue(items, today + 'T12:00')[0].minutesDifference).toBe('240');
  expect(
    timeQueue(
      [
        ...items,
        r('Duty', { ...d, arrival: d.departure, departure: today + 'T16:00', reference: '2' }),
      ],
      today + 'T17:00',
    ).every((t) => t.issue === 'Ambiguous'),
  ).toBe(true);
});
import { payBridge } from './workforce-controls.js';

const details = {
  basic: '100',
  housing: '0',
  transport: '0',
  other: '0',
  variable: '1.01',
  employeePension: '1',
  nhf: '0',
  health: '0',
  paye: '1',
  recovery: '0',
  employerPension: '2',
  employerHealth: '0',
  nsitf: '0',
  itf: '0',
  gross: '101.01',
  deductions: '2',
  net: '99.01',
  employerCost: '103.01',
};
const run = {
  ...r('Run', { period: '2026-12' }),
  lines: [{ employee: 'a', number: '1', details }],
};
it('rebuilds payroll including employer costs and catches one kobo drift', () => {
  expect(payBridge(run, [{ ...run, fields: { period: '2026-11' } }])[0]).toMatchObject({
    check: 'Balanced',
    netChange: '0.00',
  });
  expect(
    payBridge({ ...run, lines: [{ ...run.lines[0], details: { ...details, net: '99' } }] }, [])[0]
      .check,
  ).toMatch(/Check/);
});
import { earnings } from './workforce-controls.js';

it('reconciles POS source ahead of manual value and detects residuals', () => {
  const pool = {
    ...r('TeamPool', { period: '2026-12', amount: '10' }),
    lines: [{ employee: 'a', number: '1', details: { posPool: '12', share: '11.99' } }],
  };
  expect(earnings([pool])[0].unallocated).toBe('0.01');
});
import { followUp } from './workforce-controls.js';

it('reopens appealed cases without exposing other files', () => {
  const fields = { employee: 'a', deadline: '2026-12-25', caseRef: 'c' };
  const rows = [
    r('CaseAction', { ...fields, state: 'Appeal' }),
    r('CaseAction', { ...fields, state: 'Closed' }),
    r('Incident', { ...fields, reference: 'c' }),
  ];
  expect(followUp(rows, today, true)[0].next).toBe('Escalate overdue');
  expect(followUp(rows, today, false)).toEqual([]);
});
import { costBook } from './workforce-controls.js';

it('balances multi-outlet rounding and isolates missing assignments', () => {
  const times = ['A', 'B', 'C'].map((outlet, i) =>
    r('Time', {
      employee: 'a',
      arrival: today + 'T0' + i + ':00',
      departure: today + 'T0' + (i + 1) + ':00',
      outlet,
      breakMinutes: '0',
    }),
  );
  expect(costBook(run, times).reduce((n, a) => n + Math.round(+a.employerCost * 100), 0)).toBe(
    10301,
  );
  expect(costBook(run, [])[0].outlet).toBe('Unallocated');
});
import { riskReview } from './workforce-controls.js';

it('flags shared accounts across gateways and excludes superseded evidence and bank numbers', () => {
  const f = {
    bankCode: '01',
    employee: 'a',
    gateway: 'x',
    accountNo: '1234567890',
    verifiedThrough: today,
  };
  const items = [r('Destination', f), r('Destination', { ...f, employee: 'b', gateway: 'y' })];
  expect(riskReview(items, today)[0].flags).toContain('Shared');
  expect(JSON.stringify(riskReview(items, today))).not.toContain(f.accountNo);
  expect(
    riskReview([r('Destination', { ...f, accountNo: '9999999999' }), ...items], today)[0].flags,
  ).not.toContain('Shared');
});
