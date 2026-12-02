import { describe, expect, it } from 'vitest';
import { effectivePriceMinor, resolvePromotion } from './promotion.js';

const base = {
  id: 'promotion',
  nameI18n: { en: 'Happy hour' },
  priceMinor: 750,
  startsAt: null,
  endsAt: null,
  daysOfWeek: [] as number[],
  dailyStart: null,
  dailyEnd: null,
  priority: 0,
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

describe('promotion resolution in property local time', () => {
  it('never increases the price after a product reduction and retains eligible lower-priority offers', () => {
    const at = new Date('2026-09-01T12:00:00Z');
    const previousOffer = { ...base, priceMinor: 900, priority: 10 };
    const lowerOffer = { ...base, id: 'lower', priceMinor: 650, priority: 1 };
    expect(effectivePriceMinor({ priceMinor: 700, promotions: [previousOffer] }, 'UTC', at)).toBe(
      700,
    );
    expect(resolvePromotion([previousOffer], 'UTC', at, 700)).toBeNull();
    expect(resolvePromotion([previousOffer, lowerOffer], 'UTC', at, 700)).toBe(lowerOffer);
    expect(
      effectivePriceMinor({ priceMinor: 700, promotions: [previousOffer, lowerOffer] }, 'UTC', at),
    ).toBe(650);
    expect(previousOffer.priceMinor).toBe(900);
  });
  it('applies a recurring happy-hour window and excludes its end boundary', () => {
    const promotion = { ...base, daysOfWeek: [2], dailyStart: '17:00', dailyEnd: '19:00' };
    expect(resolvePromotion([promotion], 'Africa/Lagos', new Date('2026-09-01T16:30:00Z'))).toBe(
      promotion,
    );
    expect(
      resolvePromotion([promotion], 'Africa/Lagos', new Date('2026-09-01T18:00:00Z')),
    ).toBeNull();
  });

  it('carries an overnight window into the following local day', () => {
    const promotion = { ...base, daysOfWeek: [6], dailyStart: '22:00', dailyEnd: '02:00' };
    expect(resolvePromotion([promotion], 'Africa/Lagos', new Date('2026-09-05T23:30:00Z'))).toBe(
      promotion,
    );
  });

  it('uses priority, then the lowest price, while respecting absolute bounds', () => {
    const at = new Date('2026-09-01T12:00:00Z');
    const preferred = { ...base, id: 'preferred', priceMinor: 800, priority: 2 };
    const lower = { ...base, id: 'lower', priceMinor: 700, priority: 1 };
    const expired = { ...base, id: 'expired', priceMinor: 1, priority: 9, endsAt: at };
    expect(
      effectivePriceMinor({ priceMinor: 1000, promotions: [lower, preferred, expired] }, 'UTC', at),
    ).toBe(800);
  });
});
