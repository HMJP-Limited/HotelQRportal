import { describe, expect, it } from 'vitest';
import { studioDraft, studioPatch } from './product-studio-model.js';
import type { MenuItem, Outlet, ProductOutletBinding } from './types.js';

const propertyId = '11111111-1111-4111-8111-111111111111';
const outletIds = [
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
];
const outlets: Outlet[] = outletIds.map((id, index) => ({
  id,
  propertyId,
  nameI18n: { en: `Outlet ${index + 1}` },
  type: 'restaurant',
  status: 'active',
  leadTimeMinutes: 15,
  minOrderAmount: null,
  maxOrderAmount: null,
  _count: { outletMenuItems: 1, tables: 0 },
}));
const binding = (
  index: number,
  overrides: Partial<ProductOutletBinding> = {},
): ProductOutletBinding => ({
  id: `binding-${index}`,
  outletId: outletIds[index],
  priceMinor: 150000,
  currency: 'NGN',
  priceOverrideMinor: null,
  priceSource: 'legacy',
  isAvailable: false,
  stockMode: 'shared',
  revision: index + 3,
  kitchenStation: 'bar',
  availabilityWindows: ['dinner'],
  featured: true,
  sortOrder: 5,
  ...overrides,
});
const product = (): MenuItem => ({
  id: '55555555-5555-4555-8555-555555555555',
  propertyId,
  sku: 'MALT',
  baseNameI18n: { en: 'Malta Guinness' },
  baseDescI18n: {},
  isActive: true,
  allergenTags: [],
  dietaryTags: [],
  translations: [],
  revision: 7,
  catalogManaged: true,
  basePriceMinor: 150000,
  outletMenuItems: [
    binding(0),
    binding(1, { priceMinor: 180000, priceOverrideMinor: 180000, stockMode: 'outlet' }),
    binding(2, { currency: 'USD', priceMinor: 500 }),
  ],
});

describe('Product Studio review and update model', () => {
  it('reviews inherited price impact while preserving paused availability, currency and service settings', () => {
    const item = product(),
      draft = studioDraft(item, outlets, 'NGN');
    draft.basePrice = '1600';
    const { body, changes } = studioPatch(item, outlets, draft, 'NGN');
    expect(body.products[0]).toEqual({
      menuItemId: item.id,
      expectedRevision: 7,
      basePriceMinor: 160000,
      outlets: item.outletMenuItems!.map((entry) => ({
        outletId: entry.outletId,
        expectedRevision: entry.revision,
      })),
    });
    expect(changes).toHaveLength(2);
    expect(changes[1]).toMatchObject({ label: 'Outlet 1', field: 'Price · follows default' });
    expect(draft.outlets[outletIds[2]].priceMode).toBe('custom');
    expect(item.outletMenuItems![0].isAvailable).toBe(false);
  });
  it('does not turn equivalent decimal formatting into a price change', () => {
    const item = product(),
      draft = studioDraft(item, outlets, 'NGN');
    draft.basePrice = '1500.0';
    draft.outlets[outletIds[1]].price = '1800';
    const result = studioPatch(item, outlets, draft, 'NGN');
    expect(result.changes).toEqual([]);
    expect(result.body.products[0].basePriceMinor).toBeUndefined();
    expect(result.body.products[0].outlets).toEqual([]);
  });
  it('retains all binding revision checks when changing assignment without deleting or resetting fields', () => {
    const item = product(),
      draft = studioDraft(item, outlets, 'NGN');
    draft.outlets[outletIds[0]].assigned = false;
    const { body, changes } = studioPatch(item, outlets, draft, 'NGN');
    expect(body.products[0].assignedOutletIds).toEqual(outletIds.slice(1));
    expect(body.products[0].outlets).toEqual(
      item.outletMenuItems!.map((entry) => ({
        outletId: entry.outletId,
        expectedRevision: entry.revision,
      })),
    );
    expect(changes).toHaveLength(1);
  });
  it('rejects a foreign-currency binding being changed to the hotel default', () => {
    const item = product(),
      draft = studioDraft(item, outlets, 'NGN');
    draft.outlets[outletIds[2]].priceMode = 'default';
    expect(() => studioPatch(item, outlets, draft, 'NGN')).toThrow(
      'USD price cannot inherit a NGN default',
    );
  });
  it('only patches stock mode and does not include physical inventory values', () => {
    const item = product(),
      draft = studioDraft(item, outlets, 'NGN');
    draft.outlets[outletIds[0]].stockMode = 'outlet';
    expect(studioPatch(item, outlets, draft, 'NGN').body.products[0].outlets).toEqual([
      { outletId: outletIds[0], expectedRevision: 3, stockMode: 'outlet' },
    ]);
  });
  it('creates new assignments with an explicit price choice and requires a complete valid review', () => {
    const item = product();
    item.outletMenuItems = item.outletMenuItems!.slice(0, 2);
    const draft = studioDraft(item, outlets, 'NGN');
    draft.outlets[outletIds[2]].assigned = true;
    const created = studioPatch(item, outlets, draft, 'NGN').body.products[0].outlets!.find(
      (entry) => entry.outletId === outletIds[2],
    );
    expect(created).toMatchObject({
      expectedRevision: null,
      priceMode: 'default',
      isAvailable: true,
      stockMode: 'shared',
    });
    draft.outlets[outletIds[2]].availabilityWindows = [];
    expect(() => studioPatch(item, outlets, draft, 'NGN')).toThrow();
  });
});
