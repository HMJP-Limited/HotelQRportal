import { it, expect } from 'vitest';
import { allocate, staffingPlan, exceptions } from './workforce-planning.js';
import { labourVariance } from './centre.js';
import type { Entry } from './pay-engine.js';
const people = ['a', 'b', 'c'];
const shifts = people.map((employee, i) => ({
  employee,
  arrival: '2026-01-01T08:00',
  departure: '2026-01-01T1' + (i + 1) + ':00',
  breakMinutes: '0',
  outlet: 'Bar',
  reference: employee,
}));
const work: Entry[] = people.flatMap(
  (id, i) =>
    [
      { kind: 'Employee', id, fields: { number: id } },
      { kind: 'Time', id: 't' + id, fields: shifts[i] },
    ] as Entry[],
);
it.each(['Equal shares', 'Worked minutes', 'Distinct days'])(
  'conserves kobo with %s',
  (distribution) => {
    const v = { outlet: 'Bar', period: '2026-01', distribution };
    const shares = allocate(work, v, 10001);
    expect(shares).toEqual(allocate([...work].reverse(), v, 10001));
    expect(shares.reduce((n, s) => n + Math.round(Number(s.details.share) * 100), 0)).toBe(10001);
    expect(allocate(work, { ...v, outlet: 'Other' }, 10001)).toEqual([]);
  },
);
it('flags shifts with no approved hours without modifying payroll', () => {
  const duty = { kind: 'Duty', id: 'x', fields: shifts[0] };
  expect(exceptions([duty], '2026-01-02')[0].issue).toBe('No approved time');
  expect(exceptions([duty, ...work], '2026-01-02')).toEqual([]);
});
it('shortlists only eligible staff', () => {
  const rows = [
    ...work,
    { kind: 'Staffing', id: 'plan', fields: { outlet: 'Bar', day: '2026-01-08', units: '2' } },
    {
      kind: 'Contract',
      id: 'signed',
      fields: { employee: 'b', start: '2025-01-01', end: '2026-12-31', outlet: 'Bar' },
    },
  ] as Entry[];
  expect(staffingPlan(rows, '2026-01-03')[0]).toMatchObject({
    gap: '2',
    suggested: 'b',
    historicWeekday: '3',
  });
});
it('suppresses small groups and handles zero occupancy', () => {
  const plan = {
    id: 'plan',
    kind: 'LabourPlan',
    fields: { period: '2026-01', budget: '900', units: '0', value: '1000' },
  };
  const lines = ['1', '2', '3', '4', '5'].map((employee) => ({
    employee,
    number: employee,
    details: { employerCost: '100' },
  }));
  expect(labourVariance([plan], [{ ...plan, lines }]).rows[0]).toMatchObject({
    cost: '500.00',
    overBudget: '-400.00',
    costPerOccupiedRoom: '—',
  });
  expect(labourVariance([plan], [{ ...plan, lines: lines.slice(1) }]).rows[0].cost).toBe('—');
});
