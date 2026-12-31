import { it, expect } from 'vitest';
import {
  followUp,
  readiness,
  openingTrial,
  attendanceAudit,
  migration,
  renewals,
  staffing,
} from './operations334.js';
import { reviewRows } from '../../../../packages/report-ui/src/import-review';
const day = '2026-12-30';
const row = (kind: string, fields: Record<string, string>) => ({
  kind,
  fields,
  id: 'one',
  author: 'user',
});
it('keeps evidence separate from the open condition', () => {
  const r = row('ActionCase', {
    issueCode: 'BAR',
    day,
    deadline: day,
    milestoneStatus: 'Completed',
  });
  expect(followUp([r], day, [])[0].status).toBe('Completed');
  expect(followUp([r], day, [{ code: 'BAR', reason: 'Gap' }])[0].status).toBe('Reopened');
  r.fields.milestoneStatus = 'Assigned';
  expect(followUp([r], '2026-12-31', [])[0].status).toBe('Overdue');
});
it('requires current department evidence', () => {
  const first = readiness([], day)[0];
  expect(first.status).toBe('Missing');
  const signed = row('DepartmentTrial', {
    ...first,
    day,
    verifiedThrough: day,
    milestoneStatus: 'Completed',
  });
  expect(readiness([signed], day)[0].status).toBe('Verified');
  expect(readiness([signed], '2026-12-31')[0].status).toBe('Expired');
});
it('rejects imbalanced, signed and repeated accounts', () => {
  for (const text of ['A,4,0\nB,0,5', 'A,-1,0\nB,0,-1', 'A,4,0\nA,0,4'])
    expect(() => openingTrial({ providerLines: text })).toThrow();
  expect(openingTrial({ providerLines: 'A,4,0\nB,0,4' }).debits).toBe('4.00');
});
it('explains net differences and missing lines', () => {
  const old = row('ParallelLedger', { period: day, employee: 'one', net: '10' });
  expect(migration([old])[0].status).toBe('Missing calculation');
  expect(
    migration([
      old,
      {
        ...row('Run', { period: day }),
        lines: [{ number: 'A', employee: 'one', details: { net: '8' } }],
      },
    ])[0].net,
  ).toBe('-2.00');
});
it('matches local station time and isolates missing punches', () => {
  const staff = row('Employee', { login: 'user', number: 'ABC', verifiedThrough: day });
  expect(renewals([staff], 'one', day)).toHaveLength(1);
  expect(renewals([staff], 'other', day)).toHaveLength(0);
  const punch = (hour: string, direction: string) =>
    row('KioskEvent', {
      captured: String(Date.parse(day + 'T' + hour + ':00:00Z')),
      direction,
      stationKey: 's',
    });
  const start = punch('07', 'IN'),
    end = punch('14', 'OUT');
  const check = (rows: (typeof staff)[]) =>
    attendanceAudit([staff, ...rows], day + 'T16:00', 'Africa/Lagos')[0].status;
  expect(check([start])).toBe('Missing departure');
  expect(check([end])).toBe('Missing arrival');
  expect(
    check([
      end,
      start,
      row('Time', { employee: 'one', arrival: day + 'T08:00', departure: day + 'T15:00' }),
    ]),
  ).toBe('Verified hours');
});
it('estimates relief hours for an empty roster', () => {
  const x = staffing([
    row('CoveragePlan', {
      department: 'Bar',
      outlet: 'Bar',
      arrival: day + 'T08:00',
      departure: day + 'T16:00',
      minimumStaff: '1',
      occupiedRooms: '24',
      roomsPerWorker: '12',
      standardHours: '8',
      hourlyRate: '100',
    }),
  ]);
  expect(x[0].unfilled).toBe('2');
  expect(x[0].reliefCost).toBe('1600.00');
});
it('compares account IDs and labels with reserved identifiers', () => {
  expect(
    reviewRows(
      [
        { key: 'number', optional: false },
        { key: 'login', optional: false, choices: [['x', 'Test']] },
      ],
      ['A\tTest', 'A\tx'],
      [],
      [],
    ),
  ).toHaveLength(2);
});
