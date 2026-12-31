import { it, expect } from 'vitest';
import { attendanceReview, renewals } from './review364.js';
const e = { id: '1', kind: 'Employee', fields: { number: 'A', department: 'F' } };
const fields = {
  employee: '1',
  arrival: '2026-12-20T22:00',
  departure: '2026-12-21T07:00',
  outlet: 'A',
  reference: 'R',
  breakMinutes: '30',
};
const duty = { kind: 'Duty', id: 'd', fields };
it('checks missing shifts only after end and counts overnight overtime once', () => {
  expect(attendanceReview([e, duty], fields.arrival)).toEqual([]);
  expect(attendanceReview([e, duty], fields.departure)[0].review).toContain('Missing');
  const time = { kind: 'Time', id: 't', fields: { ...fields, departure: '2026-12-21T08:00' } };
  expect(attendanceReview([e, duty, time], fields.departure)[0].review).toContain('60 extra');
  expect(
    attendanceReview(
      [e, duty, time, { id: 'ot', kind: 'Overtime', fields: { work: 't', minutes: '60' } }],
      fields.departure,
    ),
  ).toEqual([]);
  expect(
    attendanceReview(
      [e, duty, time, { ...time, id: 'other', fields: { ...fields, employee: '2' } }],
      fields.departure,
    )[0].review,
  ).toContain('shared');
});
it('uses latest approved document per type and warns within 30 days', () => {
  const doc = {
    kind: 'Document',
    id: 'id',
    fields: { employee: '1', documentType: 'Permit', verifiedThrough: '2026-12-20' },
  };
  expect(renewals([e, doc], '2026-12-21')[0].priority).toBe('Overdue');
  expect(
    renewals(
      [e, { ...doc, fields: { ...doc.fields, verifiedThrough: '2027-02-01' } }, doc],
      '2026-12-21',
    ),
  ).toEqual([]);
});
