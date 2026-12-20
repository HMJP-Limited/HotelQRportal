import { describe, it, expect } from 'vitest';
import { ServiceChargePlanSchema, orderTotals, type PricingPolicy } from '@hotelqr/contracts';
import { servicePolicy } from './service-count.js';
describe('service charge eligibility', () => {
  const base: PricingPolicy = {
    vatRate: 0.075,
    serviceChargeRate: 0.1,
    unitRate: { type: 'person', scope: 'food', value: 100000, categoryIds: [] },
  };
  const food = { menuSection: 'food', categoryId: 'a' },
    drink = { menuSection: 'drinks', categoryId: 'b' };
  it('counts people once and keeps inclusive VAT unchanged', () => {
    const { policy } = servicePolicy(base, [food, drink, food], { serviceUnits: 3 }, false);
    expect(orderTotals([{ linePriceMinor: 1075000 }], policy)).toMatchObject({
      serviceCharge: '300000',
      total: '1375000',
      ofWhichVat: '75000',
    });
    expect(servicePolicy(base, [drink], {}, false).policy.fixedChargeMinor).toBe(0);
  });
  it('does not fall back to percentage on a category miss', () => {
    const selected = {
      ...base,
      unitRate: { ...base.unitRate!, scope: 'categories' as const, categoryIds: ['a'] },
    };
    expect(servicePolicy(selected, [drink], {}, false).policy.fixedChargeMinor).toBe(0);
    expect(
      servicePolicy(selected, [food], { serviceUnits: 1 }, false).policy.fixedChargeMinor,
    ).toBe(100000);
    expect(
      ServiceChargePlanSchema.safeParse({
        outlets: {},
        specialRates: [
          {
            enabled: true,
            id: '14177428-b823-404e-b60d-fcb719c35822',
            name: 'Trays',
            rate: { ...selected.unitRate, categoryIds: [] },
          },
        ],
      }).success,
    ).toBe(false);
  });
  it.each([0, 1.5, 100])('rejects invalid count %d', (serviceUnits) => {
    expect(() => servicePolicy(base, [food], { serviceUnits }, false)).toThrow();
  });
});
