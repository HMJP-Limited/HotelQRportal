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
});
