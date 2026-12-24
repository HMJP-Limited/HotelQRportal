import { expect, it } from 'vitest';
import { comparisonWindow } from './outlet-comparison.js';
const time = (date: string) => new Date(date + '+01:00');
it('compares only elapsed hours in a live trading day', () => {
  const r = comparisonWindow(
    time('2026-12-24T00:00'),
    time('2026-12-25T00:00'),
    time('2026-12-24T11:30'),
    'Africa/Lagos',
    false,
  );
  expect(r.previousStart).toEqual(time('2026-12-23T00:00'));
  expect(r.previousEnd).toEqual(time('2026-12-23T11:30'));
});
it('handles different calendar month lengths and previous years', () => {
  const args = [
    time('2024-03-01T00:00'),
    time('2024-04-01T00:00'),
    time('2024-04-03T00:00'),
    'Africa/Lagos',
  ] as const;
  expect(comparisonWindow(...args, false)).toMatchObject({
    previousStart: time('2024-02-01T00:00'),
    previousEnd: time('2024-03-01T00:00'),
  });
  expect(comparisonWindow(...args, true)).toMatchObject({
    previousStart: time('2023-03-01T00:00'),
    previousEnd: time('2023-04-01T00:00'),
  });
});

it('keeps the day before leap day distinct from an empty previous year window', () => {
  const period = comparisonWindow(
    time('2024-02-28T00:00'),
    time('2024-02-29T00:00'),
    time('2024-03-01T00:00'),
    'Africa/Lagos',
    true,
  );
  expect(period.previousEnd).toEqual(time('2023-03-01T00:00'));
});
