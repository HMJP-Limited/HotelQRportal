import { describe, expect, it } from 'vitest';
import { clockLabel, extensionReview, hotelMinute } from './shift-end.js';

describe('Hotel-local extension approval', () => {
  const check = (end: string) => extensionReview('2026-12-25T11:00', end, '2026-12-25T14:29');
  it('offers an explicit afternoon correction without changing the entered time', () => {
    expect(check('2026-12-25T03:10')).toEqual({
      invalid: true,
      ended: false,
      suggestion: '2026-12-25T15:10',
    });
    expect(clockLabel('2026-12-25T03:10')).toBe('03:10 (3:10 AM)');
    expect(clockLabel('2026-12-25T15:10')).toBe('15:10 (3:10 PM)');
    expect(check('2026-12-25T15:10')).toEqual({ invalid: false, ended: false, suggestion: null });
  });
  it('keeps historical approvals available and correctly handles the next day', () => {
    expect(check('')).toMatchObject({ invalid: true, suggestion: null });
    expect(check('2026-12-25T11:00').invalid).toBe(true);
    expect(check('2026-12-25T12:32')).toEqual({ invalid: false, ended: true, suggestion: null });
    expect(check('2026-12-26T03:10')).toEqual({ invalid: false, ended: false, suggestion: null });
    expect(check('2026-12-24T08:10').suggestion).toBeNull();
  });
  it('uses hotel time for midnight and noon', () => {
    const midnight = hotelMinute('2026-12-25T23:00:00Z', 'Africa/Lagos');
    expect(midnight).toBe('2026-12-26T00:00');
    expect(clockLabel(midnight)).toBe('00:00 (12:00 AM)');
    expect(clockLabel('2026-12-25T12:00')).toBe('12:00 (12:00 PM)');
  });
});
