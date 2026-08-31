import { z } from 'zod';
import { LanguageTagSchema } from './qr-session.js';
import { MoneyMinorSchema } from './money.js';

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

export const OutletMenuItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  priceMinor: MoneyMinorSchema,
  imageUrl: z.string().url().nullable(),
  allergenTags: z.array(AllergenTagSchema),
  dietaryTags: z.array(DietaryTagSchema),
  available: z.boolean(),
  daypart: z.array(z.enum(['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'])),
});
export type OutletMenuItem = z.infer<typeof OutletMenuItemSchema>;

export const GetMenuQuerySchema = z.object({
  lang: LanguageTagSchema.optional(),
  filterAllergen: z.array(AllergenTagSchema).optional(),
  dietary: z.array(DietaryTagSchema).optional(),
});
export type GetMenuQuery = z.infer<typeof GetMenuQuerySchema>;

export const MenuResponseSchema = z.object({
  outletId: z.string().uuid(),
  language: LanguageTagSchema,
  daypart: z.enum(['all_day', 'breakfast', 'lunch', 'dinner', 'late_night']),
  items: z.array(OutletMenuItemSchema),
});
export type MenuResponse = z.infer<typeof MenuResponseSchema>;
