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
