import { previousReportPeriod } from './report-comparison.js';
import { describe, it, expect } from 'vitest';
import {
  dateWindow,
  nextOccurrences,
  dueOccurrences,
  type CalendarInput,
} from './report-calendar.js';
const base: CalendarInput = {
  frequency: 'daily',
  timeZone: 'Africa/Lagos',
  localTime: '07:00',
  weekStart: 1,
  fiscalStartMonth: 1,
  deliveryDay: 1,
  graceHours: 0,
};
describe('report calendar', () => {
  it('compares complete fiscal years and leap months using calendar boundaries', () => {
    expect(previousReportPeriod('2024-02-01', '2024-02-29')).toEqual({
      from: '2024-01-01',
      to: '2024-01-31',
    });
    expect(previousReportPeriod('2026-04-01', '2027-03-31')).toEqual({
      from: '2025-04-01',
      to: '2026-03-31',
    });
    expect(previousReportPeriod('2026-11-09', '2026-11-15')).toEqual({
      from: '2026-11-02',
      to: '2026-11-08',
    });
  });
  it.each([
    ['daily', 1, '2026-11-15', '2026-11-15', '2026-11-16T06:00:00.000Z'],
    ['weekly', 1, '2026-11-09', '2026-11-15', '2026-11-16T06:00:00.000Z'],
    ['monthly', 2, '2026-11-01', '2026-11-30', '2026-12-02T06:00:00.000Z'],
    ['quarterly', 3, '2026-10-01', '2026-12-31', '2027-01-03T06:00:00.000Z'],
    ['semiannual', 5, '2026-07-01', '2026-12-31', '2027-01-05T06:00:00.000Z'],
    ['annual', 10, '2026-01-01', '2026-12-31', '2027-01-10T06:00:00.000Z'],
  ] as const)(
    '%s reports the previous complete calendar period',
    (frequency, deliveryDay, from, to, runAt) => {
      expect(
        nextOccurrences({ ...base, frequency, deliveryDay }, new Date('2026-11-15T12:00Z'), 1)[0],
      ).toMatchObject({ from, to, runAt });
    },
  );
  it('uses 23/25 hour DST days without adding fixed UTC durations', () => {
    const spring = dateWindow('2026-03-08', '2026-03-08', 'America/New_York');
    const fall = dateWindow('2026-11-01', '2026-11-01', 'America/New_York');
    expect((spring.end.getTime() - spring.start.getTime()) / 3600000).toBe(23);
    expect((fall.end.getTime() - fall.start.getTime()) / 3600000).toBe(25);
  });
  it('handles leap years and fiscal year boundaries', () => {
    expect(
      nextOccurrences(
        { ...base, frequency: 'monthly', deliveryDay: 2 },
        new Date('2024-03-01T00:00Z'),
        1,
      )[0],
    ).toMatchObject({ from: '2024-02-01', to: '2024-02-29' });
    expect(
      nextOccurrences(
        { ...base, frequency: 'annual', fiscalStartMonth: 4, deliveryDay: 10 },
        new Date('2026-11-15T00:00Z'),
        1,
      )[0],
    ).toMatchObject({ from: '2026-04-01', to: '2027-03-31' });
  });
  it('shifts delivery by grace hours without changing the report period', () => {
    expect(
      nextOccurrences({ ...base, graceHours: 48 }, new Date('2026-11-15T12:00Z'), 1)[0],
    ).toMatchObject({ from: '2026-11-13', to: '2026-11-13', runAt: '2026-11-16T06:00:00.000Z' });
  });
  it('caps catch-up to the latest three periods and advances the durable cursor', () => {
    const result = dueOccurrences(
      base,
      new Date('2026-11-01T06:00Z'),
      new Date('2026-11-15T08:00Z'),
    );
    expect(result.occurrences).toHaveLength(3);
    expect(result.omitted).toBe(12);
    expect(result.occurrences[2].to).toBe('2026-11-14');
    expect(result.nextRunAt.toISOString()).toBe('2026-11-16T06:00:00.000Z');
  });
  it('rejects invalid zones, impossible dates and ranges above 370 days', () => {
    expect(() => dateWindow('2026-02-30', '2026-03-01', 'UTC')).toThrow();
    expect(() => dateWindow('2026-01-01', '2027-12-31', 'UTC')).toThrow();
    expect(() => nextOccurrences({ ...base, timeZone: 'invalid' })).toThrow();
  });
});

it('uses precise hotel-local range boundaries and rejects reversed or ambiguous clock times', () => {
  const day = '2026-12-27',
    zone = 'Africa/Lagos';
  const w = dateWindow(day, '2026-12-28', zone, { fromTime: '22:15', untilTime: '08:00' });
  expect(w.start.toISOString()).toBe('2026-12-27T21:15:00.000Z');
  expect(w.end.toISOString()).toBe('2026-12-28T07:00:00.000Z');
  expect(dateWindow(day, day, zone, { fromTime: '07:00' }).end.toISOString()).toBe(
    '2026-12-27T23:00:00.000Z',
  );
  expect(() => dateWindow(day, day, zone, { fromTime: '08:00', untilTime: '07:00' })).toThrow();
  expect(() =>
    dateWindow('2026-11-01', '2026-11-01', 'America/New_York', { fromTime: '01:30' }),
  ).toThrow();
});
