import { describe, expect, it } from 'vitest';
import {
  availableDayparts,
  parseItemDayparts,
  resolveActiveDaypart,
  resolveOutletDaypart,
} from './daypart.js';

const config = [
  { daypart: 'breakfast', start: '06:00', end: '11:00', days: [1, 2, 3, 4, 5] },
  { daypart: 'late_night', start: '22:00', end: '06:00' },
];

describe('FR-CM-007 active daypart resolution', () => {
  it('uses the property time zone instead of the server time zone', () => {
    expect(resolveActiveDaypart(config, 'Africa/Lagos', new Date('2026-08-31T07:30:00Z'))).toBe(
      'breakfast',
    );
    expect(
      resolveActiveDaypart(config, 'America/Los_Angeles', new Date('2026-08-31T07:30:00Z')),
    ).toBe('late_night');
  });

  it('handles windows that cross midnight', () => {
    expect(resolveActiveDaypart(config, 'Africa/Lagos', new Date('2026-08-31T22:30:00Z'))).toBe(
      'late_night',
    );
    expect(resolveActiveDaypart(config, 'Africa/Lagos', new Date('2026-08-31T03:30:00Z'))).toBe(
      'late_night',
    );
  });

  it('uses safe all-day defaults for malformed configuration', () => {
    expect(resolveActiveDaypart({ bad: true }, 'Africa/Lagos')).toBe('all_day');
    expect(parseItemDayparts(null)).toEqual(['all_day']);
    expect(availableDayparts(null)).toEqual(['all_day']);
  });

  it('honours a bounded operational override and automatically expires it', () => {
    const now = new Date('2026-08-31T07:30:00Z');
    const outlet = {
      daypartConfig: config,
      daypartOverride: 'dinner',
      daypartOverrideUntil: new Date('2026-08-31T10:00:00Z'),
    };
    expect(resolveOutletDaypart(outlet, 'Africa/Lagos', now)).toBe('dinner');
    expect(resolveOutletDaypart(outlet, 'Africa/Lagos', new Date('2026-08-31T11:00:00Z'))).toBe(
      'all_day',
    );
  });
});
