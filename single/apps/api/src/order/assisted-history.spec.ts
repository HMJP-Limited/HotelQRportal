import { describe, it, expect } from 'vitest';
import { calendarPeriod, historyQuery, statsQuery } from './assisted-history.js';
describe('Personal order statistics', () => {
  it.each([
    ['day', '2026-12-17', '2026-12-17', '2026-12-17'],
    ['week', '2026-12-16', '2026-12-13', '2026-12-19'],
    ['week', '2026-12-13', '2026-12-13', '2026-12-19'],
    ['week', '2026-12-19', '2026-12-13', '2026-12-19'],
    ['week', '2026-01-01', '2025-12-28', '2026-01-03'],
    ['month', '2024-02-13', '2024-02-01', '2024-02-29'],
    ['year', '2024-02-29', '2024-01-01', '2024-12-31'],
  ])('uses the entire calendar %s covering %s', (period, anchor, from, to) => {
    const range = calendarPeriod(
      statsQuery.parse({ period, anchor }),
      'Africa/Lagos',
      '2026-12-20',
    );
    expect(range).toMatchObject({ from, to });
    expect(range.start.getTime()).toBe(Date.parse(from + 'T00:00:00+01:00'));
    expect(range.end.getTime()).toBe(Date.parse(to + 'T00:00:00+01:00') + 86400000);
  });
  it('handles daylight saving and blocks user substitution or future ranges', () => {
    const r = calendarPeriod({ period: 'week' }, 'America/New_York', '2026-03-08');
    expect(r.end.getTime() - r.start.getTime()).toBe(167 * 3600000);
    expect(r.next).toBeNull();
    expect(() =>
      calendarPeriod({ period: 'day', anchor: '2026-11-18' }, 'UTC', '2026-11-17'),
    ).toThrow();
    expect(() => historyQuery.parse({ actorId: 'someone-else' })).toThrow();
    expect(() => statsQuery.parse({ userId: 'someone-else' })).toThrow();
    expect(historyQuery.parse({})).toEqual({ day: 'today', page: 1 });
  });
});
