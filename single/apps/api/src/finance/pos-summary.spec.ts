import { describe, it, expect } from 'vitest';
import { clock } from './pos-day.js';
import { localMidnight, shiftPeriod } from './pos-summary.js';

describe('POS calendar (property zone)', () => {
  it('switches business dates at Lagos midnight regardless of host timezone', () => {
    const date = localMidnight('2026-12-17', 'Africa/Lagos');
    expect(date.toISOString()).toBe('2026-12-16T23:00:00.000Z');
    expect(clock('Africa/Lagos', new Date(+date - 1))).toEqual({
      date: '2026-12-16',
      time: '23:59',
    });
    expect(clock('Africa/Lagos', date)).toEqual({ date: '2026-12-17', time: '00:00' });
  });
  it('keeps whole days across daylight saving', () => {
    const at = (d: string) => +localMidnight(d, 'America/New_York');
    expect(at('2026-03-09') - at('2026-03-08')).toBe(23 * 3600000);
    expect(at('2026-11-02') - at('2026-11-01')).toBe(25 * 3600000);
  });
});

describe('Shift periods', () => {
  it('handles overnight periods across month and year boundaries in hotel time', () => {
    expect(shiftPeriod('2026-12-31', '22:00', '06:00', 'Africa/Lagos')).toEqual({
      start: new Date('2026-12-31T21:00Z'),
      end: new Date('2027-01-01T05:00Z'),
      timed: true,
    });
  });
  it('rejects missing, repeated or equal boundaries', () => {
    expect(() => shiftPeriod('2026-03-08', '02:30', '06:00', 'America/New_York')).toThrow();
    expect(() => shiftPeriod('2026-11-01', '01:00', '06:00', 'America/New_York')).toThrow();
    expect(() => shiftPeriod('2026-12-31', '06:00', '06:00', 'Africa/Lagos')).toThrow();
  });
});
