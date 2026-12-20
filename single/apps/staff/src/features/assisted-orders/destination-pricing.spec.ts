import { orderTotals } from '@hotelqr/contracts';
import { describe, expect, it } from 'vitest';
import { destinationPricing } from './destination-pricing.js';

const pricing = { vatRate: '0.075', serviceChargeRate: '0.05' };
const roomPricing = { ...pricing, serviceChargeRate: 0, fixedChargeMinor: 100000 };
const menu = { pricing, roomPricing };
const lines = [{ linePriceMinor: 215000 }, { linePriceMinor: 860000 }];

describe('POS destination pricing', () => {
  it('uses one room fee in place of the outlet percentage when switching destinations', () => {
    const totals = ['room/1', 'table/1', 'pickup', 'room/2'].map((destination) =>
      orderTotals(lines, destinationPricing(menu, destination)!),
    );
    expect(totals.map((t) => t.serviceCharge)).toEqual(['100000', '50000', '50000', '100000']);
    expect(totals.every((t) => t.ofWhichVat === '75000')).toBe(true);
  });

  it('does not charge for an empty cart or a room with fees disabled', () => {
    expect(orderTotals([], destinationPricing(menu, 'room/1')!).total).toBe('0');
    const disabled = { pricing, roomPricing: { ...pricing, serviceChargeRate: 0 } };
    expect(orderTotals(lines, destinationPricing(disabled, 'room/1')!).total).toBe('1075000');
  });

  it('requires a room policy for old cached menus and still allows counter pricing', () => {
    expect(destinationPricing({ pricing }, 'room/1')).toBeUndefined();
    expect(destinationPricing(undefined, 'room/1')).toBeUndefined();
    expect(destinationPricing({ pricing }, 'pickup')).toBe(pricing);
  });
});
