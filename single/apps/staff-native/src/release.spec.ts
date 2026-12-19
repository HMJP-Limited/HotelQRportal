import { describe, it, expect } from 'vitest';
import { cashButtons, queueAge, scanProduct, verifiedStatus, volumePercent } from './release';
describe('Pilot 18 till controls', () => {
  it('rejects login portals, missing capabilities and unsupported themes', () => {
    const status = {
      hotelName: 'Hotel',
      issuer: null,
      enabled: false,
      badgeEnabled: true,
      passkeyEnabled: false,
      theme: 'hospitality_sand',
    };
    expect(verifiedStatus(status)).toBe(true);
    for (const wrong of [
      null,
      '<html>',
      { ...status, theme: 'unknown' },
      { ...status, passkeyEnabled: undefined },
      { ...status, hotelName: '' },
    ])
      expect(verifiedStatus(wrong)).toBe(false);
  });
  it('matches an exact scanner SKU even with other results or an active filter', () => {
    const apple = { sku: 'M1' },
      pair = { sku: 'M12' };
    expect(scanProduct(' m1 ', [apple, pair], [pair])).toBe(apple);
    expect(scanProduct('m1', [apple, apple], [pair])).toBeUndefined();
    expect(scanProduct(' ', [apple], [apple])).toBeUndefined();
    expect(scanProduct('ma', [apple], [apple])).toBe(apple);
  });
  it('validates quick cash amounts', () => {
    expect(cashButtons('100, 200, 500,1000')).toEqual([100, 200, 500, 1000]);
    for (const bad of ['', '0', '1,1', '1,0.5', '2,-1', '1,2,3,4,5,6,7', '1,', 'NaN'])
      expect(() => cashButtons(bad)).toThrow();
  });
  it('shows the age of queued jobs even after restart', () => {
    expect(queueAge(0, 3660000)).toBe('1 h 1 min');
    expect(queueAge(1000, 0)).toBe('0 min');
  });
  it('restores valid notification levels only', () => {
    for (const bad of [null, '0', '101', '5.9', 'bad']) expect(volumePercent(bad)).toBe(100);
    expect(volumePercent('5')).toBe(5);
    expect(volumePercent('67')).toBe(67);
  });
});
