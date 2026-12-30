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
