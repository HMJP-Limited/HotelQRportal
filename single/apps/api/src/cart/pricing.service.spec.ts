import { describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PricingService } from './pricing.service.js';

function createPricing() {
  return new PricingService(
    new ConfigService({
      hotel: { vatRate: 0.075, serviceChargeRate: 0.1 },
    }),
  );
}

describe('FR-CO-003 pricing', () => {
  it('discloses inclusive VAT without adding it to the total twice', () => {
    const result = createPricing().computeTotals([{ linePriceMinor: 10_000 }]);

    expect(result).toEqual({
      itemsSubtotal: '10000',
      ofWhichVat: '698',
      serviceCharge: '930',
      gratuity: null,
      total: '10930',
    });
  });

  it('prices modifiers per unit before multiplying the quantity', () => {
    expect(createPricing().computeLinePrice(2_000, 3, [250, 50])).toEqual({
      unitPriceMinor: 2_300,
      linePriceMinor: 6_900,
    });
  });

  it('matches the documented NGN worked example with half-up integer rounding', () => {
    expect(createPricing().computeTotals([{ linePriceMinor: 1_200_000 }])).toEqual({
      itemsSubtotal: '1200000',
      ofWhichVat: '83721',
      serviceCharge: '111628',
      gratuity: null,
      total: '1311628',
    });
  });

  it('accepts per-property decimal policies without binary-float accumulation', () => {
    expect(
      createPricing().computeTotals([{ linePriceMinor: 10_005 }], {
        vatRate: '0.075',
        serviceChargeRate: '0.125',
      }),
    ).toEqual({
      itemsSubtotal: '10005',
      ofWhichVat: '698',
      serviceCharge: '1163',
      gratuity: null,
      total: '11168',
    });
  });
});
