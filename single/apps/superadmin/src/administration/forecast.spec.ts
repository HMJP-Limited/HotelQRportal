import { expect, it } from 'vitest';
import { forecast } from './forecast';
it('distinguishes reserve, growth and recovery', () => {
  const g = 2 ** 30,
    s = [
      { at: 0, percent: 90 },
      { at: 86400, percent: 92 },
    ];
  expect(forecast(s, 44 * g, 100 * g)).toContain('2.0 days');
  expect(forecast([], 4 * g, 100 * g)).toContain('suspended');
  expect(forecast(s, 6 * g, 100 * g)).toContain('suspended');
  expect(forecast([...s, { at: 90000, percent: 89 }], 10 * g, 100 * g)).toContain('No net growth');
});
