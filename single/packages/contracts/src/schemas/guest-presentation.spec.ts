import { describe, expect, it } from 'vitest';
import {
  GUEST_DESIGNS,
  GuestDesignSchema,
  GuestExperienceConfigSchema,
  GuestPresentationSchema,
  UpdateGuestExperienceSchema,
  resolveGuestPresentation,
} from './guest-presentation.js';
import { BrandingConfigSchema } from './property.js';
import { UpdateMenuItemSchema } from './admin.js';

const outletId = '12345678-1234-4234-8234-123456789abc';

describe('customer ordering presentation contracts', () => {
  it('supports all ten designs with complete safe palettes', () => {
    expect(GuestDesignSchema.options).toHaveLength(10);
    for (const design of GuestDesignSchema.options) {
      expect(GuestPresentationSchema.parse({ design }).design).toBe(design);
      for (const colour of [
        'primaryColor',
        'primaryForegroundColor',
        'accentColor',
        'surfaceColor',
      ] as const)
        expect(GUEST_DESIGNS[design][colour]).toMatch(/^#[a-f0-9]{6}$/i);
    }
  });
  it('keeps existing branding compatible and defaults essential controls on', () => {
    expect(BrandingConfigSchema.parse({}).guestExperience).toBeUndefined();
    expect(resolveGuestPresentation(undefined)).toMatchObject({
      design: 'express',
      menuSwitcher: 'buttons',
      defaultMenu: 'auto',
      showSearch: true,
      stickyBasket: true,
      imageFit: 'cover',
    });
  });
  it('resolves an outlet override and inherits the hotel default elsewhere', () => {
    const config = {
      default: { design: 'garden' },
      outletOverrides: { [outletId]: { design: 'resort' } },
    };
    expect(resolveGuestPresentation(config, outletId).design).toBe('resort');
    expect(resolveGuestPresentation(config).design).toBe('garden');
    expect(resolveGuestPresentation(config, 'other').design).toBe('garden');
  });
  it('inherits menu settings independently of a legacy outlet design override', () => {
    const config = {
      default: { design: 'garden', menuSwitcher: 'dropdown', defaultMenu: 'drinks' },
      outletOverrides: { [outletId]: { design: 'resort', defaultMenu: 'food' } },
    };
    expect(resolveGuestPresentation(config, outletId)).toMatchObject({
      design: 'resort',
      menuSwitcher: 'dropdown',
      defaultMenu: 'food',
    });
    expect(resolveGuestPresentation(config)).toMatchObject({
      design: 'garden',
      menuSwitcher: 'dropdown',
      defaultMenu: 'drinks',
    });
  });
  it('allows clearing an override while requiring a hotel default', () => {
    expect(UpdateGuestExperienceSchema.safeParse({ outletId, settings: null }).success).toBe(true);
    expect(UpdateGuestExperienceSchema.safeParse({ settings: null }).success).toBe(false);
    expect(
      UpdateGuestExperienceSchema.safeParse({ settings: {}, propertyId: outletId }).success,
    ).toBe(false);
  });
  it('rejects unsupported options, hidden allergens, invalid references and oversized copy', () => {
    for (const input of [
      { design: 'unknown' },
      { showAllergens: false },
      { featuredMenuItemId: 'not-an-id' },
      { copy: { en: { heading: 'x'.repeat(81) } } },
      { copy: { zz: { heading: 'Hi' } } },
    ])
      expect(GuestPresentationSchema.safeParse(input).success).toBe(false);
    expect(
      GuestExperienceConfigSchema.safeParse({ outletOverrides: { unknown: {} } }).success,
    ).toBe(false);
  });
  it('accepts web photos and clearing a photo, and rejects executable URL schemes', () => {
    expect(UpdateMenuItemSchema.parse({ imageUrl: null }).imageUrl).toBeNull();
    expect(
      UpdateMenuItemSchema.safeParse({ imageUrl: 'https://hotel.example/meal.jpg' }).success,
    ).toBe(true);
    expect(UpdateMenuItemSchema.safeParse({ imageUrl: 'javascript:alert(1)' }).success).toBe(false);
  });
});
