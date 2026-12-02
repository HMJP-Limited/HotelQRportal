import { describe, expect, it } from 'vitest';
import { buildBulkPricing, bulkDraftIsStale, type BulkDrafts } from './bulk-pricing-model.js';
import type { MenuItem, Outlet } from './types.js';

const product = {
  id: 'product',
  propertyId: 'hotel',
  sku: 'MALT-330',
  baseNameI18n: { en: 'Malta Guinness' },
  baseDescI18n: {},
  isActive: true,
  allergenTags: [],
  dietaryTags: [],
  translations: [],
  revision: 3,
  catalogManaged: true,
  basePriceMinor: 150000,
  outletMenuItems: [
    {
      id: 'b1',
      outletId: 'restaurant',
      priceMinor: 150000,
      currency: 'NGN',
      priceSource: 'legacy',
      priceOverrideMinor: null,
      stockMode: 'shared',
      revision: 2,
      isAvailable: false,
      kitchenStation: 'bar',
      availabilityWindows: ['dinner'],
      sortOrder: 1,
      featured: false,
    },
    {
      id: 'b2',
      outletId: 'rooms',
      priceMinor: 180000,
      currency: 'NGN',
      priceSource: 'custom',
      priceOverrideMinor: 180000,
      stockMode: 'outlet',
      revision: 8,
      isAvailable: true,
      kitchenStation: 'cold',
      availabilityWindows: ['all_day'],
      sortOrder: 2,
      featured: false,
    },
    {
      id: 'b3',
      outletId: 'bar',
      priceMinor: 500,
      currency: 'USD',
      priceSource: 'legacy',
      priceOverrideMinor: null,
      stockMode: 'shared',
      revision: 5,
      isAvailable: true,
      kitchenStation: 'bar',
      availabilityWindows: ['all_day'],
      sortOrder: 3,
      featured: false,
    },
  ],
} as MenuItem;
const outlets = [
  { id: 'restaurant', nameI18n: { en: 'Restaurant' } },
  { id: 'rooms', nameI18n: { en: 'Rooms' } },
  { id: 'bar', nameI18n: { en: 'Bar' } },
].map((outlet) => ({
  ...outlet,
  propertyId: 'hotel',
  type: 'restaurant',
  status: 'active',
  leadTimeMinutes: 15,
  minOrderAmount: null,
  maxOrderAmount: null,
  _count: { outletMenuItems: 1, tables: 0 },
})) satisfies Outlet[];
const make = (basePrice?: string): BulkDrafts => ({
  product: { baseline: structuredClone(product), basePrice, outlets: {} },
});
const compile = (drafts: BulkDrafts) => buildBulkPricing(drafts, 'hotel', 'NGN', outlets);

describe('bulk pricing review and request', () => {
  it('updates inherited prices but preserves explicit prices, foreign currencies and paused outlets', () => {
    const result = compile(make('1600.25'));
    expect(result.changes).toEqual([
      expect.objectContaining({ outlet: 'Product default', after: 160025 }),
      expect.objectContaining({ outlet: 'Restaurant', after: 160025, inherited: true }),
    ]);
    expect(result.request.products[0]).toEqual({
      menuItemId: 'product',
      expectedRevision: 3,
      basePriceMinor: 160025,
      outlets: [
        { outletId: 'restaurant', expectedRevision: 2 },
        { outletId: 'rooms', expectedRevision: 8 },
        { outletId: 'bar', expectedRevision: 5 },
      ],
    });
    expect(product.outletMenuItems![0].isAvailable).toBe(false);
  });
  it('supports zero prices and same-price changes of inheritance without rounding', () => {
    const drafts = make();
    drafts.product.outlets.restaurant = { mode: 'custom', price: '1500.00' };
    drafts.product.outlets.rooms = { mode: 'custom', price: '0' };
    const result = compile(drafts);
    expect(result.request.products[0].outlets).toEqual([
      { outletId: 'restaurant', expectedRevision: 2, priceMode: 'custom', priceMinor: 150000 },
      { outletId: 'rooms', expectedRevision: 8, priceMode: 'custom', priceMinor: 0 },
    ]);
    expect(result.changes).toHaveLength(2);
  });
  it('restores a custom outlet to the draft default', () => {
    const drafts = make('1700');
    drafts.product.outlets.rooms = { mode: 'default', price: '' };
    const result = compile(drafts);
    expect(result.changes.find((row) => row.outlet === 'Rooms')).toMatchObject({
      before: 180000,
      after: 170000,
      beforeMode: 'Custom',
      afterMode: 'Inherited',
    });
    expect(
      result.request.products[0].outlets?.find((row) => row.outletId === 'rooms'),
    ).toMatchObject({ expectedRevision: 8, priceMode: 'default' });
  });
  it('rejects invalid amounts and cross-currency inheritance', () => {
    for (const value of ['', '-1', '1e3', '1.001', '21474836.48'])
      expect(() => compile(make(value))).toThrow();
    const drafts = make();
    drafts.product.outlets.bar = { mode: 'default', price: '5' };
    expect(() => compile(drafts)).toThrow('USD outlet prices cannot inherit a NGN default');
  });
  it('does not silently convert legacy product pricing when adding a default', () => {
    const drafts = make('1600');
    drafts.product.baseline.catalogManaged = false;
    const result = compile(drafts);
    expect(result.changes).toHaveLength(1);
    expect(result.request.products[0]).not.toHaveProperty('catalogManaged');
    expect(result.request.products[0].outlets?.every((row) => row.priceMode === undefined)).toBe(
      true,
    );
  });
  it('produces no write for equivalent monetary values', () => {
    expect(compile(make('1500.0')).request.products).toHaveLength(0);
    const drafts = make();
    drafts.product.outlets.rooms = { mode: 'custom', price: '1800' };
    expect(compile(drafts).changes).toHaveLength(0);
  });
  it('detects changed or removed outlet bindings even when the product revision is unchanged', () => {
    const draft = make().product;
    expect(bulkDraftIsStale(draft, product)).toBe(false);
    const current = structuredClone(product);
    current.outletMenuItems![0].revision++;
    expect(bulkDraftIsStale(draft, current)).toBe(true);
    expect(bulkDraftIsStale(draft, { ...product, outletMenuItems: [] })).toBe(true);
    expect(bulkDraftIsStale(draft, undefined)).toBe(true);
  });
});
