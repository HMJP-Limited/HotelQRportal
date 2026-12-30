import { expect, it } from 'vitest';
import { centre, workforceTrends } from './centre.js';
const scope = {
  admin: false,
  hr: false,
  pay: false,
  review: false,
  treasury: false,
  team: [],
  now: '2026-12-01T10:00',
  lead: false,
};
it('keeps setup checks out of self service', () => {
  expect(centre([], [], '2026-12-01', scope)).toEqual([]);
  expect(centre([], [], '2026-12-01', { ...scope, admin: true })[0].rows).toHaveLength(6);
});
it('suppresses small pay groups and crosses the year boundary', () => {
  const check = (count: number) =>
    workforceTrends(
      [],
      [
        {
          id: '1',
          kind: 'Run',
          fields: { period: '2026-01' },
          lines: Array.from({ length: count }, (_, i) => ({
            employee: String(i),
            number: String(i),
            details: { gross: '100', overtime: '5' },
          })),
        },
      ],
      '2026-01-15',
    )[0].rows;
  expect(check(4)[0].gross).toBe('—');
  expect(check(5)[0].gross).toBe('500.00');
  expect(check(5)[11].period).toBe('2025-02');
});
