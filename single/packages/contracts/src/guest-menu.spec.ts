import { expect, it } from 'vitest';
import {
  allergenConflicts,
  ALLERGEN_TAGS,
  DIETARY_TAGS,
  GUEST_MENU_SECTIONS,
} from './guest-menu.js';
import { AllergenTagSchema, DietaryTagSchema } from './schemas/menu.js';
import { GuestMenuSectionSchema } from './schemas/guest-presentation.js';

it('uses the same filters and conflict tags for guest menus and API validation', () => {
  expect(DIETARY_TAGS).toEqual(DietaryTagSchema.options);
  expect(GUEST_MENU_SECTIONS).toEqual(GuestMenuSectionSchema.options);
  for (const input of [
    ALLERGEN_TAGS,
    [],
    ['eggs', 'wheat', 'eggs'],
    ['milk', 'unknown'],
    'nuts',
    null,
    [42],
    [['milk']],
  ]) {
    const result = AllergenTagSchema.array().safeParse(input);
    expect(allergenConflicts(input)).toEqual(result.success ? result.data : []);
  }
});
