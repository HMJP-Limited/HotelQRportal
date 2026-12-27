import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { PrismaClient } from '@prisma/client';
import { CartResponseSchema } from '@hotelqr/contracts';
import { CartService } from './cart.service.js';
import { PricingService } from './pricing.service.js';
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function fixture(language = 'en') {
  const data = {
    id: id(1),
    outletId: id(2),
    guestSession: { deviceLanguage: language },
    outlet: {
      propertyId: id(9),
      property: {
        baseCurrency: 'NGN',
        timeZone: 'Africa/Lagos',
        taxConfig: { vatRate: 0.075 },
        serviceChargePolicy: { serviceChargeRate: 0.1 },
      },
    },
    items: [
      {
        id: id(3),
        outletMenuItemId: id(4),
        quantity: 2,
        selectedModifiers: [{ groupId: id(5), optionId: id(6), qty: 2 }],
        notes: 'Sauce on the side',
        unitPriceMinor: 250000,
        linePriceMinor: 500000,
        allergenWarnings: ['milk'],
        allergenAcknowledgements: ['milk'],
        outletMenuItem: {
          menuItemId: id(7),
          priceMinor: 200000,
          promotions: [],
          menuItem: {
            sku: 'TDH-BLUE-001',
            categoryId: id(8),
            imageUrl: null,
            allergenTags: ['peanuts'],
            baseNameI18n: { en: 'Rice', ar: 'أرز' },
            translations: [
              {
                language: 'en',
                name: 'Approved rice',
                allergenDisclosure: 'Prepared with peanuts.',
              },
              {
                language: 'ar',
                name: 'أرز معتمد',
                allergenDisclosure: 'يحتوي على الفول السوداني.',
              },
            ],
            modifierGroups: [
              {
                id: id(5),
                nameI18n: { en: 'Extras', ar: 'إضافات' },
                type: 'multiple',
                min: 0,
                max: 2,
                options: [
                  {
                    id: id(6),
                    nameI18n: { en: 'Sauce', ar: 'صلصة' },
                    priceDeltaMinor: 25000,
                    allergenTags: ['milk'],
                  },
                ],
              },
            ],
          },
        },
      },
    ],
  };
  const prisma = {
    promoCampaign: { findMany: vi.fn().mockResolvedValue([]) },
    cart: {
      findFirst: vi.fn().mockResolvedValue({ id: data.id, outletId: data.outletId }),
      findUnique: vi.fn().mockResolvedValue(data),
    },
  };
  const pricing = new PricingService(new ConfigService());
  const service = new CartService(prisma as unknown as PrismaClient, pricing);
  return { data, prisma, service };
}
describe('guest cart presentation', () => {
  it('returns localized modifier choices and allergens without repricing stored lines', async () => {
    const { service, prisma } = fixture('ar');
    const cart = CartResponseSchema.parse(await service.getOrCreateCart(id(7), id(2)));
    expect(cart.items[0]).toMatchObject({
      name: 'أرز معتمد',
      quantity: 2,
      unitPriceMinor: '250000',
      linePriceMinor: '500000',
      allergenTags: ['peanuts'],
      allergenDisclosure: 'يحتوي على الفول السوداني.',
      allergenConflictWarnings: ['milk'],
      allergenAcknowledgements: ['milk'],
      selectedModifiers: [{ groupId: id(5), optionId: id(6), qty: 2 }],
      modifierGroups: [
        {
          id: id(5),
          name: 'إضافات',
          options: [{ name: 'صلصة', priceDeltaMinor: '25000', allergenTags: ['milk'] }],
        },
      ],
    });
    expect(cart.totals.itemsSubtotal).toBe('500000');
    expect(cart.totals.total).toBe('546512');
    expect(prisma.cart.findUnique).toHaveBeenCalledTimes(1);
  });
  it('falls back to approved English disclosure and names when the locale is unavailable', async () => {
    const { service } = fixture('fr');
    const cart = CartResponseSchema.parse(await service.getOrCreateCart(id(7), id(2)));
    expect(cart.items[0].name).toBe('Approved rice');
    expect(cart.items[0].allergenDisclosure).toBe('Prepared with peanuts.');
    expect(cart.items[0].modifierGroups?.[0].name).toBe('Extras');
  });
  it('preserves unresolved selection IDs so removed options must be reviewed rather than silently dropped', async () => {
    const { service, data } = fixture();
    data.items[0].outletMenuItem.menuItem.modifierGroups = [];
    const cart = CartResponseSchema.parse(await service.getOrCreateCart(id(7), id(2)));
    expect(cart.items[0].selectedModifiers).toHaveLength(1);
    expect(cart.items[0].modifierGroups).toEqual([]);
    expect(cart.items[0].unitPriceMinor).toBe('250000');
  });
  it('retains the guest/outlet boundary before loading display metadata', async () => {
    const { service, prisma } = fixture();
    await expect(service.getOrCreateCart(id(7), id(8))).rejects.toThrow();
    expect(prisma.cart.findUnique).not.toHaveBeenCalled();
  });
  it('accepts legacy cart clients while making metadata available to new clients', async () => {
    const { service } = fixture();
    const cart = await service.getOrCreateCart(id(7), id(2));
    const legacy = JSON.parse(JSON.stringify(cart));
    delete legacy.items[0].modifierGroups;
    delete legacy.items[0].allergenTags;
    delete legacy.items[0].allergenDisclosure;
    expect(CartResponseSchema.safeParse(legacy).success).toBe(true);
  });
});
describe('hotel-wide allergen feature switch', () => {
  it('suppresses active cart metadata while retaining saved tags and acknowledgement history', async () => {
    const f = fixture();
    (f.data.outlet.property as any).allergensEnabled = false;
    const disabled = CartResponseSchema.parse(await f.service.getOrCreateCart(id(7), id(2)));
    expect(disabled.items[0]).toMatchObject({
      allergenTags: [],
      allergenDisclosure: null,
      allergenAcknowledgements: [],
      allergenConflictWarnings: [],
    });
    expect(disabled.items[0].modifierGroups?.[0].options[0].allergenTags).toEqual([]);
    expect(f.data.items[0].allergenAcknowledgements).toEqual(['milk']);
    expect(f.data.items[0].outletMenuItem.menuItem.allergenTags).toEqual(['peanuts']);
    (f.data.outlet.property as any).allergensEnabled = true;
    const restored = await f.service.getOrCreateCart(id(7), id(2));
    expect(restored.items[0].allergenTags).toEqual(['peanuts']);
    expect(restored.items[0].allergenConflictWarnings).toEqual(['milk']);
  });
  it('bypasses conflicts while off and restores them when on, without bypassing modifier validation', () => {
    const f = fixture();
    const item = {
      ...f.data.items[0].outletMenuItem,
      outlet: { property: { allergensEnabled: false } },
    };
    const prefs = { allergenExclusions: ['peanuts'], dietaryRequirements: [] };
    const validate = (enabled: boolean) =>
      (f.service as any).validateSelection(
        { ...item, outlet: { property: { allergensEnabled: enabled } } },
        [],
        prefs,
        [],
      );
    expect(validate(false).missingAcknowledgements).toEqual([]);
    expect(validate(true).missingAcknowledgements).toEqual(['peanuts']);
    expect(() =>
      (f.service as any).validateSelection(
        item,
        [{ groupId: id(9), optionId: id(10), qty: 1 }],
        prefs,
        [],
      ),
    ).toThrow();
  });
});
