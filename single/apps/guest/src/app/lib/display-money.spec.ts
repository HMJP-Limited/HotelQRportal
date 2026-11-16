import { describe, expect, it } from 'vitest';
import type { GuestPropertyContext } from '@hotelqr/contracts';
import { displayMoney, rateDisclosure } from './display-money';

const context: GuestPropertyContext = {
  allergensEnabled: true,
  propertyId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
  propertyName: 'Palm Hotel',
  locale: 'en-NG',
  baseCurrency: 'NGN',
  displayCurrency: 'USD',
  displayRate: '0.00063',
  displayRateUpdatedAt: '2026-09-04T00:00:00.000Z',
  displayCurrencies: ['NGN', 'USD'],
  reservationHandoffAvailable: false,
  branding: {
    logoUrl: null,
    heroImageUrl: null,
    primaryColor: '#155e45',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f3f1e9',
  },
};

describe('display-only currency conversion', () => {
  it('converts base minor units at the configured rate', () => {
    expect(displayMoney('100000', context, 'en-US')).toBe('$0.63');
  });

  it('discloses that settlement remains in base currency', () => {
    expect(rateDisclosure(context)).toContain('charged in NGN');
    expect(rateDisclosure({ ...context, displayCurrency: 'NGN', displayRate: '1' })).toBeNull();
  });
});
