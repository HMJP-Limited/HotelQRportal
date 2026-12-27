import { expect, it } from 'vitest';
import { planStock } from './stock-planning.js';
it('calculates pack-sized replenishment and allocates demand once across expiring lots', () => {
  const demand = { units: 30, recent: 7, waste: 2, peak: 9, counted: -1, changes: 1 };
  expect(
    planStock(3, { minimum: 5, target: 20, pack: 6 }, demand, [
      { days: 1, units: 4 },
      { days: 1, units: 2 },
    ]),
  ).toMatchObject({
    reorder: 18,
    atRisk: 4,
    cover: 3,
    risks: ['Large issue', 'Count or adjustment', 'Waste', 'Expiry risk'],
  });
  expect(planStock(0, undefined, undefined, [])).toMatchObject({ cover: null, reorder: 0 });
});
