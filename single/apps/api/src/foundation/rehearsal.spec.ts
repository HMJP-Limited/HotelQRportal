import { it, expect } from 'vitest';
import { attendanceLab, sandbox } from './rehearsal.js';
it('runs the full synthetic device matrix', () => {
  const rows = attendanceLab({ model: 'All' });
  expect(rows).toHaveLength(56);
  expect(rows.filter((x) => x.check !== 'Pass')).toEqual([]);
});
it.each(['Success', 'Failed', 'Reversed', 'Corrected', 'Partial'])(
  'simulates payroll with %s',
  (scenario) => {
    const rows = sandbox({ count: '12', months: '12', base: '180000', scenario });
    expect(rows).toHaveLength(132);
    expect(rows.filter((r) => r.event === 'Promotion')).toHaveLength(10);
    expect(
      rows.every(
        (r) => r.check === (['Success', 'Corrected'].includes(scenario) ? 'Balanced' : 'Review'),
      ),
    ).toBe(true);
  },
);
import { premiums } from './rota.js';
import { journalControl, readiness } from './workforce-readiness.js';
it('prorates weekend breaks and pays only one split premium per day', () => {
  const rows = [
    {
      kind: 'DutyPay',
      id: 'r',
      fields: { outlet: 'A', start: '2026-05-01', weekendRate: '600', value: '500', minutes: '60' },
    },
    ...['17', '09', '13'].map((t) => ({
      kind: 'Time',
      id: t,
      fields: {
        arrival: '2026-05-02T' + t + ':00',
        departure: '2026-05-02T' + (+t + 2) + ':00',
        breakMinutes: '30',
        employee: 'e',
        outlet: 'A',
      },
    })),
  ];
  expect(premiums(rows, 'e', '2026-05')).toMatchObject({ weekendPay: 270000, splitPay: 50000 });
  expect(premiums(rows, 'other', '2026-05').splitPay).toBe(0);
});
it('flags unmapped, unbalanced and incomplete files', () => {
  const line = { employee: 'e', details: { net: '100', employerCost: '200' } };
  const run = { id: 'r', kind: 'Run', fields: { period: '2026-01' }, lines: [line] };
  expect(journalControl([], [run])[0].check).toBe('Investigate imbalance');
  line.details.net = '200';
  expect(journalControl([], [run])[0].check).toBe('Review accounts');
  expect(
    readiness(
      [{ id: 'e', kind: 'Employee', fields: { number: '1', legalName: 'Demo' } }],
      [],
      '2026-02-01',
    )[0].coverage,
  ).toBe('0%');
});
it.each(['Delayed','Replay','Switch requested','Statement mismatch'])('guards monthly close for %s',scenario=>{
 const [r]=sandbox({count:'1',months:'1',base:'120000',scenario})
 expect(r.monthLock).toBe(scenario==='Replay'?'Ready for review':'Blocked')
 expect(r.switchGateway).toBe('Blocked')
 if(scenario==='Replay')expect(r.duplicateEvents).toBe('1')
 if(scenario==='Statement mismatch')expect(r.statementVariance).toBe('1.00')
})
