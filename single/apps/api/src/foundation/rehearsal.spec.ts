import { it, expect } from 'vitest';
import { attendanceLab, sandbox } from './rehearsal.js';
it('runs the full synthetic device matrix', () => {
  const rows = attendanceLab({ model: 'All' });
  expect(rows).toHaveLength(42);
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
