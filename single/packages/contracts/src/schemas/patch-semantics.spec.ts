import { describe, expect, it } from 'vitest';
import { UpdateMenuItemSchema, UpdateOutletSchema, UpdatePropertySchema } from './admin.js';

describe('Zod migration preserves partial update semantics', () => {
  it('does not clear allergens, dietary tags or descriptions when saving only a photo', () => {
    const update = { imageUrl: 'https://photos.example.invalid/dish.jpg' };
    expect(UpdateMenuItemSchema.parse(update)).toEqual(update);
    expect(UpdateMenuItemSchema.parse({ imageUrl: null })).toEqual({ imageUrl: null });
  });
  it('does not introduce create-time defaults into unrelated outlet or hotel edits', () => {
    expect(UpdateOutletSchema.parse({ nameI18n: { en: 'Pool bar' } })).toEqual({
      nameI18n: { en: 'Pool bar' },
    });
    expect(UpdatePropertySchema.parse({ name: 'Hotel' })).toEqual({ name: 'Hotel' });
  });
});
