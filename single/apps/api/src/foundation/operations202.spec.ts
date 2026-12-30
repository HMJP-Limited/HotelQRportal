import { expect, it } from 'vitest';
import { attendanceReview } from './workforce-planning.js';
const shift = {
  arrival: '2026-01-01T08:00',
  departure: '2026-01-01T16:00',
  employee: 'a',
  outlet: 'bar',
  reference: 'A',
};
it('requires approval at the duty outlet', () => {
  const duty = { kind: 'Duty', id: '1', fields: shift };
  const time = { kind: 'Time', id: '2', fields: { ...shift, outlet: 'kitchen' } };
  expect(attendanceReview([duty, time], '2026-01-02')[0].issue).toMatch(/Missing/);
  expect(attendanceReview([duty, { ...time, fields: shift }], '2026-01-02')[0].issue).toBe(
    'Matched',
  );
});
import { cycleRegister } from './period-pay.js';
it('credits only matched receipts in the same period', () => {
  const fields = { period: '2026-11', employee: 'a', reference: 'r' };
  const item = {
    id: 'x',
    kind: 'CyclePay',
    fields,
    lines: [{ employee: 'a', number: '7', details: { period: fields.period, net: '12.34' } }],
  };
  const receipt = {
    id: 't',
    kind: 'CycleReceipt',
    fields: { ...fields, cycleReference: 'r', value: '12.34' },
  };
  expect(
    cycleRegister([item, receipt, { ...item, fields: { ...fields, reference: 's' } }])[0],
  ).toMatchObject({ cycles: '2', credited: '12.34', unconfirmed: '12.34' });
});
import { matchStatement } from './payroll-settlement.js';
it('matches bank splits and batches once, rejecting duplicates and underpayment', () => {
  const payees = ['A', 'B'].map((number) => ({
    number,
    net: '10.00',
    status: 'Cleared',
    reference: 'r' + number,
  }));
  const h = 'Amount,Reference,Staff,Transaction ID\n';
  const text = h + '7,rA,A,1\n3,rA,A,2\n10,rB,B,3';
  matchStatement(payees, text);
  matchStatement(payees, (h + '20,rA+rB,A+B,1').replaceAll(',', '\t'));
  expect(() => matchStatement(payees, text.replace('B,3', 'B,2'))).toThrow();
  expect(() => matchStatement(payees, text.replace('7,', '6,'))).toThrow();
  expect(() => matchStatement(payees, h + '20,rA+rA,A+A,1')).toThrow();
});
import { filingControl } from './compliance.js';
it('routes rejected obligations back for correction', () => {
  const calendar = { id: 'c', kind: 'Calendar', fields: { deadline: '2026-03-01' } };
  const receipt = {
    id: 'r',
    kind: 'PortalReceipt',
    fields: { calendar: 'c', response: 'Rejected' },
  };
  expect(filingControl([calendar, receipt], '2026-03-02')[0]).toMatchObject({
    overdue: 'Yes',
    next: 'Correct and resubmit',
  });
});
import { createHmac } from 'node:crypto';
import { vi } from 'vitest';
import { devices, verifyPunch } from './clock-punch.js';
import { outcomes, rehearsal } from './treasury-rehearsal.js';
import { providers, columns, providerFile } from './compliance.js';
it.each(devices)('validates signed %s bridge fixtures and rejects changed locations', (model) => {
  const key = 'sample-device-test-material-only-202';
  vi.stubEnv('LADYLYNX_CLOCKS', JSON.stringify({ hotel: { device: key } }));
  try {
    const timestamp = Date.now(),
      at = '2026-10-01T05:15';
    const signature = createHmac('sha256', key)
      .update(
        JSON.stringify([
          'punch-v1',
          'hotel',
          'device',
          timestamp,
          'e',
          model,
          '005',
          at,
          'IN',
          0,
          'bar',
        ]),
      )
      .digest('hex');
    const event = {
      hotel: 'hotel',
      device: 'device',
      timestamp,
      eventId: 'e',
      model,
      number: '005',
      at,
      direction: 'IN',
      breakMinutes: 0,
      outlet: 'bar',
      signature,
    };
    expect(verifyPunch(event).id).toEqual(verifyPunch({ ...event }).id);
    expect(() => verifyPunch({ ...event, outlet: 'rooms' })).toThrow();
  } finally {
    vi.unstubAllEnvs();
  }
});
it.each(providers)('checks %s file totals and duplicate PINs', (provider) => {
  const period = '2026-11',
    person = {
      period,
      staff: 'AA01',
      employee: 'Example',
      rsa: 'PEN000000000001',
      pfa: 'Example PFA',
      employeePension: '1.00',
      employerPension: '2.00',
    };
  const config = {
    provider,
    activation: 'Live',
    employerCode: 'QA',
    instructions: columns.map((k) => k + '=' + k).join('\n'),
  };
  expect(Buffer.from(providerFile([person], period, config), 'base64').toString()).toContain(
    '3.00',
  );
  expect(() => providerFile([person, person], period, config)).toThrow();
});
it.each(['Paystack', 'Monnify', 'Flutterwave', 'CoralPay'])(
  'conserves funds in %s simulation',
  (gateway) => {
    for (const scenario of outcomes) {
      const [r] = rehearsal(
        { value: '200', budget: '200', reference: 'ref', scenario, gateway },
        [{ employee: 'A', number: '001', details: { net: '125' } }],
        new Set(['A']),
      );
      expect(+r.available + +r.debited + +r.reserved).toEqual(200);
      expect(+r.debited).toBe(['Cleared', 'Duplicate callback'].includes(scenario) ? 125 : 0);
    }
  },
);
