import { expect, it } from 'vitest';
import { suggestedUnits, siteProgress } from './activation.js';
it('orders whole packs only when the available balance is low', () => {
  expect(suggestedUnits(10, 40, 12, 8)).toBe(36);
  for (const q of [11, -4, 19.1]) expect(suggestedUnits(10, 40, 12, q)).toBe(0);
  expect(suggestedUnits(10, 40, 0, 4)).toBe(0);
});
it('counts a drink once at Inner Bar and blocks an uncounted supply route', () => {
  const routes = ['Restaurant', 'Rooms', 'Inner Bar'].map((source) => ({
    required: true,
    source,
    target: 'Inner Bar',
    counted: true,
    issues: [],
    lines: [{ id: 'lager', issues: [] }],
  }));
  const requirements = [
    { site: 'Inner Bar', items: ['lager'], issues: [], card: { opening: true, rule: true } },
  ];
  const check = () =>
    siteProgress({ routes, requirements } as unknown as Parameters<typeof siteProgress>[0]);
  expect(check()).toMatchObject([{ total: 1, ready: 1, percent: 100 }]);
  routes[0]!.counted = false;
  expect(check()[0]?.ready).toBe(0);
});
