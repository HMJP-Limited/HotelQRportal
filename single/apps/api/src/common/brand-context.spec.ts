import { describe, expect, it } from 'vitest';
import { BrandIdentitySchema } from '@hotelqr/contracts';
import { resolvePropertyContext } from './property-context.js';

describe('brand identity alongside existing guest presentations', () => {
  it('keeps the selected outlet design and exposes only its resolved presentation', () => {
    const outletId = '44444444-4444-4444-8444-444444444444';
    const foreignOutletId = '55555555-5555-4555-8555-555555555555';
    const context = resolvePropertyContext(
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Hotel',
        locale: 'en-NG',
        baseCurrency: 'NGN',
        currencyDisplay: null,
        reservationUrl: null,
        branding: {
          brandKit: BrandIdentitySchema.parse({ displayName: 'Our brand' }),
          guestExperience: {
            default: { design: 'express' },
            outletOverrides: {
              [outletId]: { design: 'garden' },
              [foreignOutletId]: { design: 'resort' },
            },
          },
        },
      },
      null,
      undefined,
      outletId,
    );
    expect(context.branding.brandKit?.displayName).toBe('Our brand');
    expect(context.presentation?.design).toBe('garden');
    expect(context.branding.guestExperience).toBeUndefined();
    expect(JSON.stringify(context)).not.toContain(foreignOutletId);
  });
});
