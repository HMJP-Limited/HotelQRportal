// Shared menu values for the browser and the server validators.
export { textDirection } from './direction.js';
export const ALLERGEN_TAGS = [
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
  // US-9 names wheat explicitly rather than the wider EU cereals-containing-gluten category.
  'wheat',
] as const;
export const DIETARY_TAGS = [
  'vegan',
  'vegetarian',
  'halal',
  'kosher',
  'gluten_free',
  'nut_free',
  'dairy_free',
] as const;

export const GUEST_MENU_SECTIONS = ['food', 'drinks'] as const;

export function allergenConflicts(input: unknown) {
  const valid = (v: unknown): v is (typeof ALLERGEN_TAGS)[number] =>
    ALLERGEN_TAGS.some((tag) => tag === v);
  return Array.isArray(input) && input.every(valid) ? input : [];
}
