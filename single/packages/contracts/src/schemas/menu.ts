import { z } from 'zod';
import { LanguageTagSchema } from './language.js';
import { CurrencyCodeSchema, MoneyMinorSchema } from './money.js';
import { GuestPropertyContextSchema } from './property.js';

export const AllergenTagSchema = z.enum([
  // EU-14 per EU Reg 1169/2011
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soybeans',
  'milk',
  'tree_nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
  // US-9 (FDA) overlaps with EU-14; equivalent coverage is mapped in the data
]);
export type AllergenTag = z.infer<typeof AllergenTagSchema>;

export const DietaryTagSchema = z.enum([
  'vegan',
  'vegetarian',
  'halal',
  'kosher',
  'gluten_free',
  'nut_free',
  'dairy_free',
]);
export type DietaryTag = z.infer<typeof DietaryTagSchema>;

export const DaypartSchema = z.enum(['all_day', 'breakfast', 'lunch', 'dinner', 'late_night']);
export type Daypart = z.infer<typeof DaypartSchema>;

export const KitchenStationSchema = z.enum(['general', 'hot', 'cold', 'bar', 'pastry']);
export type KitchenStation = z.infer<typeof KitchenStationSchema>;

export const DaypartWindowSchema = z.object({
  daypart: DaypartSchema,
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  days: z.array(z.number().int().min(0).max(6)).optional(),
  minOrderAmount: z.number().int().nonnegative().optional(),
  maxOrderAmount: z.number().int().positive().optional(),
});
export type DaypartWindow = z.infer<typeof DaypartWindowSchema>;

export const ModifierOptionSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  priceDeltaMinor: MoneyMinorSchema,
  allergenTags: z.array(AllergenTagSchema),
});

export const ModifierGroupSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  type: z.enum(['single', 'multiple']),
  min: z.number().int().min(0),
  max: z.number().int().positive().nullable(),
  options: z.array(ModifierOptionSchema),
});

export const OutletMenuItemSchema = z.object({
  id: z.string().uuid(),
  menuItemId: z.string().uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  allergenDisclosure: z.string().nullable(),
  priceMinor: MoneyMinorSchema,
  regularPriceMinor: MoneyMinorSchema,
  promotion: z
    .object({
      id: z.string().uuid(),
      name: z.string().min(1),
      endsAt: z.string().datetime().nullable(),
    })
    .nullable(),
  currency: CurrencyCodeSchema,
  imageUrl: z.string().url().nullable(),
  allergenTags: z.array(AllergenTagSchema),
  dietaryTags: z.array(DietaryTagSchema),
  available: z.boolean(),
  daypart: z.array(DaypartSchema),
  featured: z.boolean(),
  kitchenStation: KitchenStationSchema,
  modifierGroups: z.array(ModifierGroupSchema),
  recommendations: z.array(
    z.object({
      type: z.enum(['upsell', 'cross_sell']),
      item: z.object({
        id: z.string().uuid(),
        name: z.string().min(1),
        priceMinor: MoneyMinorSchema,
        regularPriceMinor: MoneyMinorSchema,
        currency: CurrencyCodeSchema,
        imageUrl: z.string().url().nullable(),
      }),
    }),
  ),
});
export type OutletMenuItem = z.infer<typeof OutletMenuItemSchema>;

export const MenuItemDetailSchema = OutletMenuItemSchema.extend({
  is86d: z.boolean(),
  context: GuestPropertyContextSchema,
});
export type MenuItemDetail = z.infer<typeof MenuItemDetailSchema>;

export const GetMenuQuerySchema = z.object({
  lang: LanguageTagSchema.optional(),
  filter: z.string().optional(),
  dietary: z.string().optional(),
});
export type GetMenuQuery = z.infer<typeof GetMenuQuerySchema>;

export const MenuResponseSchema = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid(),
  outletName: z.string().min(1),
  outletType: z.enum(['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa']),
  language: LanguageTagSchema,
  languages: z.array(LanguageTagSchema),
  timeZone: z.string().min(1),
  daypart: DaypartSchema,
  availableDayparts: z.array(DaypartSchema),
  paused: z.boolean(),
  pausedReason: z.string().nullable(),
  context: GuestPropertyContextSchema,
  items: z.array(OutletMenuItemSchema),
});
export type MenuResponse = z.infer<typeof MenuResponseSchema>;
