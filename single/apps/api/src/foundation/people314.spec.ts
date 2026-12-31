import { expect, it } from 'vitest';
import { personnelReview, specialistRisks } from './workforce-readiness.js';
import { budgets } from './workforce-audit.js';
import { posAttendance } from './workforce-planning.js';
import type { Entry } from './pay-engine.js';
const day = '2026-12-01';
const employee: Entry = {
  id: 'a',
  kind: 'Employee',
  fields: { login: 'user', number: 'A', department: 'Bar', legalName: 'Test Name' },
};
const peer = {
  ...employee,
  id: 'b',
  fields: { ...employee.fields, login: 'peer', number: 'B', legalName: 'test  name' },
};
it('distinguishes duplicate names and counts only current renewals', () => {
  const doc = {
    kind: 'Document',
    id: 'x',
    fields: { employee: 'a', documentType: 'Permit', verifiedThrough: day },
  };
  const rows = personnelReview([employee, peer, doc], [], day);
  expect(rows[0].identity).toContain('Check same name');
  expect(rows[0].renewals).toContain('due soon');
  expect(rows[1].renewals).toBe('—');
  expect(
    personnelReview(
      [
        employee,
        doc,
        { ...doc, id: 'y', fields: { ...doc.fields, verifiedThrough: '2027-02-01' } },
      ],
      [],
      day,
    )[0].renewals,
  ).toBe('—');
});
it('annualises the applicable override and highlights missing pay rates', () => {
  const result = budgets(
    [
      employee,
      peer,
      { kind: 'Grade', id: 'g', fields: { code: 'G', basic: '100000' } },
      { kind: 'Contract', id: 'c', fields: { employee: 'a', grade: 'G' } },
      { kind: 'Salary', id: 's', fields: { employee: 'a', basic: '120000', end: day } },
    ],
    day,
  );
  expect(result[0]).toMatchObject({
    missingRates: '1',
    monthlyFixed: '120000.00',
    annualRunRate: '1440000.00',
  });
});
it('separates shift boundaries and flags ambiguous punch intervals', () => {
  const shift = {
    login: 'user',
    shift: '1',
    breakMinutes: '0',
    arrival: day + 'T08:00',
    departure: day + 'T16:00',
    outlet: 'Bar',
  };
  const time = { kind: 'Time', id: 't', fields: { ...shift, employee: 'a' } };
  const check = (...rows: Entry[]) =>
    posAttendance([employee, ...rows], [shift], '2026-12-02')[0].review;
  expect(check({ ...time, fields: { ...time.fields, arrival: shift.departure } })).toBe(
    'Missing attendance',
  );
  expect(check(time, { ...time, id: 'other' })).toBe('Check split intervals');
  expect(check(time, { ...time, id: 'd', kind: 'Duty' })).toBe('Matched');
});
it('respects a newer revocation on a payroll assignment', () => {
  const staff = [
    {
      id: 'user',
      name: 'test',
      role: 'accountant',
      assignment: 'id',
      outlet: null,
      duty: 'Payroll',
    },
  ];
  const grant = {
    kind: 'Grant',
    id: 'g',
    fields: { assignment: 'id', action: 'Grant', duty: 'review' },
  };
  expect(specialistRisks([grant], staff)).toHaveLength(1);
  expect(
    specialistRisks(
      [{ ...grant, id: 'r', fields: { ...grant.fields, action: 'Revoke' } }, grant],
      staff,
    ),
  ).toEqual([]);
});
