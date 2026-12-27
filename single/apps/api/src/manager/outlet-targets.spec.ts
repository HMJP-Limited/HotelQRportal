import { expect, it } from 'vitest';
import { score, targetPeriod, targetInput } from './outlet-targets.js';
const zone = 'Africa/Lagos',
  at = new Date('2026-12-24T11:00:00Z');
const day = targetPeriod(at, zone, 'day');
const plan = { metric: 'sales', tolerance: 10, grace: 25, goal: 1000 } as const;
it('resets at hotel midnight, Monday and month boundaries', () => {
  expect(day.start.toISOString()).toBe('2026-12-23T23:00:00.000Z');
  expect(targetPeriod(at, zone, 'week').cycle).toBe('2026-12-21');
  expect(targetPeriod(at, zone, 'month').end.toISOString()).toBe('2026-12-31T23:00:00.000Z');
});
it('compares both directions against elapsed pace after grace', () => {
  expect(score(plan, 0, day, day.start).status).toBe('early');
  expect(score(plan, 450, day, at)).toMatchObject({
    expected: 500,
    variance: -50,
    status: 'behind',
  });
  expect(score(plan, 549, day, at).status).toBe('on_track');
  expect(score(plan, 550, day, at).status).toBe('ahead');
  expect(score(plan, 1000, day, day.end).status).toBe('on_track');
});
it('evaluates caps in full and ignores favourable differences', () => {
  for (const metric of ['executive', 'due'] as const) {
    expect(score({ ...plan, metric }, 800, day, at).status).toBe('within');
    expect(score({ ...plan, metric }, 1100, day, at).status).toBe('over');
    expect(score({ ...plan, metric, tolerance: 0 }, 1000, day, at).status).toBe('within');
  }
  expect(targetInput.shape.goal.safeParse(0).success).toBe(false);
});
