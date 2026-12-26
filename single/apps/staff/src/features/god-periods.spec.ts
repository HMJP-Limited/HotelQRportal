import { describe, expect, it } from 'vitest';
import { godPeriod, interval } from './god-periods.js';
import { transactionLabel } from '@hotelqr/contracts';
describe('God View calendar pages', () => {
  it.each([
    ['week', '2027-01-03', '2026-12-28', '2027-01-04'],
    ['month', '2024-02-29', '2024-02-01', '2024-03-01'],
    ['quarter', '2026-12-26', '2026-10-01', '2027-01-01'],
    ['half', '2026-06-30', '2026-01-01', '2026-07-01'],
    ['half', '2026-07-01', '2026-07-01', '2027-01-01'],
    ['year', '2026-12-26', '2026-01-01', '2027-01-01'],
  ])('uses an exclusive local end for %s on %s', (id, today, from, to) => {
    expect(interval(today, godPeriod(id)!.period)).toEqual({
      from: from + 'T00:00',
      to: to + 'T00:00',
    });
  });
  it('keeps lifetime separate and rejects unknown periods', () => {
    expect(godPeriod('all')?.period).toBe('All time');
    expect(godPeriod('quarterly')).toBeUndefined();
  });
  it('combines service and payment labels without exposing Executive purpose', () => {
    expect(
      transactionLabel({
        status: 'Internal · covered · private note',
        method: 'owner_internal',
        breakfast: true,
        split: true,
        due: 0,
      }),
    ).toBe('Breakfast · Split · Executive · covered');
    expect(
      transactionLabel({
        status: 'placed',
        method: 'manual_pos',
        credit: 50,
        due: 40,
        lines: [{ promotion: 'Special' }],
      }),
    ).toBe('Credit · Promotion · manual_pos · placed · Balance due');
  });
});
