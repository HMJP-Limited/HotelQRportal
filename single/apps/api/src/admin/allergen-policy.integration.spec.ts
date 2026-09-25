import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EU14_ALLERGENS, US9_ALLERGENS } from '@hotelqr/contracts';
import { AdminMenuItemService, AdminPropertyService } from './admin.services.js';

const prisma = new PrismaClient();
const properties = new AdminPropertyService(prisma);
const menuItems = new AdminMenuItemService(prisma);
let propertyId = '';
let itemId = '';

describe('NFR-COMP-002 per-property allergen policy', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const marker = randomUUID().slice(0, 8);
    const property = await prisma.property.create({ data: { name: `Allergen policy ${marker}` } });
    propertyId = property.id;
    const item = await menuItems.create({
      propertyId,
      sku: `ALLERGEN-${marker}`,
      baseNameI18n: { en: 'Policy dish' },
      baseDescI18n: {},
      allergenTags: ['celery'],
      dietaryTags: [],
    });
    itemId = item.id;
  });

  afterAll(async () => {
    if (itemId) {
      await prisma.modifierOption.deleteMany({ where: { modifierGroup: { menuItemId: itemId } } });
      await prisma.modifierGroup.deleteMany({ where: { menuItemId: itemId } });
      await prisma.menuItem.deleteMany({ where: { id: itemId } });
    }
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });

  it('defaults properties to the complete EU-14 standard', async () => {
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    expect(property.allergenStandard).toBe('eu14');
    expect(new Set(property.allergenTags)).toEqual(new Set(EU14_ALLERGENS));
  });

  it('blocks a narrower jurisdiction while catalog data still uses excluded tags', async () => {
    await expect(
      properties.updateAllergenPolicy(
        propertyId,
        { standard: 'us9', tags: US9_ALLERGENS },
        'admin-1',
      ),
    ).rejects.toMatchObject({
      response: { error: { code: 'ALLERGEN_POLICY_IN_USE' } },
    });
  });

  it('persists US-9 and enforces it for dishes and modifier options', async () => {
    await menuItems.update(itemId, { allergenTags: ['milk'] });
    await expect(
      properties.updateAllergenPolicy(
        propertyId,
        { standard: 'us9', tags: US9_ALLERGENS },
        'admin-1',
      ),
    ).resolves.toMatchObject({ allergenStandard: 'us9', allergenTags: US9_ALLERGENS });

    await expect(menuItems.update(itemId, { allergenTags: ['mustard'] })).rejects.toMatchObject({
      response: { error: { code: 'ALLERGEN_OUTSIDE_PROPERTY_POLICY' } },
    });
    await expect(
      menuItems.addModifierGroup(itemId, {
        nameI18n: { en: 'Sauce' },
        type: 'single',
        min: 0,
        options: [{ nameI18n: { en: 'Mustard' }, priceDeltaMinor: 0, allergenTags: ['mustard'] }],
      }),
    ).rejects.toMatchObject({
      response: { error: { code: 'ALLERGEN_OUTSIDE_PROPERTY_POLICY' } },
    });
    await expect(
      menuItems.addModifierGroup(itemId, {
        nameI18n: { en: 'Dairy' },
        type: 'single',
        min: 0,
        options: [{ nameI18n: { en: 'Milk' }, priceDeltaMinor: 0, allergenTags: ['milk'] }],
      }),
    ).resolves.toMatchObject({ options: [{ allergenTags: ['milk'] }] });
  });

  it('rejects corrupt jurisdiction presets at the database boundary', async () => {
    await expect(
      prisma.property.update({
        where: { id: propertyId },
        data: { allergenStandard: 'us9', allergenTags: EU14_ALLERGENS },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.property.update({
        where: { id: propertyId },
        data: { allergenStandard: 'custom', allergenTags: ['unreviewed-value'] },
      }),
    ).rejects.toThrow();
  });
});
