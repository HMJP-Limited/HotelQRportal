import { expect, it } from 'vitest';
import { productDocument } from './product-document.js';
import type { MenuItem, Outlet, Property } from './types.js';

const property = { name: 'Hotel', baseCurrency: 'NGN', timeZone: 'Africa/Lagos' } as Property;
const outlets: Outlet[] = ['Bar', 'Rooms', 'Restaurant'].map((id) => ({
  id,
  nameI18n: { en: id },
  propertyId: 'hotel',
  type: 'bar',
  status: 'active',
  leadTimeMinutes: 15,
  minOrderAmount: null,
  maxOrderAmount: null,
  _count: { outletMenuItems: 1, tables: 0 },
}));
const product: MenuItem = {
  id: 'test',
  propertyId: 'hotel',
  baseDescI18n: {},
  allergenTags: [],
  dietaryTags: [],
  translations: [],
  sku: 'TEST',
  baseNameI18n: { en: 'Water' },
  basePriceMinor: 150000,
  isActive: true,
  outletMenuItems: outlets.map((o) => ({
    outletId: o.id,
    id: o.id,
    priceOverrideMinor: null,
    stockMode: 'shared',
    revision: 1,
    kitchenStation: '',
    availabilityWindows: [],
    featured: false,
    sortOrder: 0,
    priceMinor: 150000,
    currency: 'NGN',
    isAvailable: true,
  })),
};
function detail(item: MenuItem, outletId?: string) {
  return productDocument([item], property, outlets, 'Menu', true, outletId).sections[0].rows;
}
it('prints one price summary when all outlet prices equal the base', () => {
  const rows = detail(product);
  expect(rows).toContainEqual(['Outlet pricing', 'Same price at all outlets']);
  expect(rows.filter(([k]) => k.startsWith('Outlet ·'))).toHaveLength(0);
});
it('lists a changed price and foreign currency and retains availability separately', () => {
  const item = structuredClone(product);
  item.outletMenuItems![0].isAvailable = false;
  item.outletMenuItems![1].priceMinor = 0;
  item.outletMenuItems![2].currency = 'USD';
  const rows = detail(item);
  expect(rows).toContainEqual(['Outlet pricing', 'Base price except where listed']);
  expect(rows).toContainEqual(['Unavailable', 'Bar']);
  expect(rows.filter(([k]) => k.startsWith('Outlet ·'))).toEqual([
    ['Outlet · Rooms', '₦0.00'],
    [
      'Outlet · Restaurant',
      new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'USD' }).format(1500),
    ],
  ]);
});
it('identifies filtered and partially assigned outlets and flags missing bindings', () => {
  expect(detail(product, 'Bar')).toContainEqual(['Assigned outlets', 'Bar']);
  const item = {
    ...product,
    catalogAssignmentMode: 'selected' as const,
    catalogOutletIds: ['Bar', 'Rooms'],
    outletMenuItems: product.outletMenuItems!.slice(0, 1),
  };
  const rows = detail(item);
  expect(rows).toContainEqual(['Assigned outlets', 'Bar, Rooms']);
  expect(rows).toContainEqual(['Outlet · Rooms', 'Price not configured']);
  expect(rows.flat()).not.toContain('Same price at all outlets');
});

it('keeps category headings, photos and rows aligned for both export layouts', () => {
  const members = [
    ['D', 'Water', 'Drinks'],
    ['A', 'Stew', 'Meals'],
    ['C', 'Coffee', 'Drinks'],
    ['B', 'Bread', ''],
  ];
  const items = members.map(
    ([sku, name, category]) =>
      ({
        ...product,
        sku,
        baseNameI18n: { en: name },
        category: { id: category, nameI18n: { en: category } },
      }) as MenuItem,
  );
  for (const detailed of [false, true]) {
    const report = productDocument(
      items,
      {
        ...property,
        branding: { logoUrl: 'https://example.test/api/v1/brand-assets/test/logo.png' },
      },
      outlets,
      'Menu',
      detailed,
    );
    expect(report.categories).toEqual([
      { name: 'Drinks', start: 0, end: 2 },
      { name: 'Meals', start: 2, end: 3 },
      { name: 'Uncategorised', start: 3, end: 4 },
    ]);
    expect(report.logoUrl).toBe('/api/v1/brand-assets/test/logo.png');
    expect(report.portraits.map((p) => p.sku)).toEqual(['C', 'D', 'A', 'B']);
    expect(
      detailed
        ? report.sections.map((s) => s.title)
        : report.sections[0].rows.map((r) => r[0].split('\n')[0]),
    ).toEqual(['Coffee', 'Water', 'Stew', 'Bread']);
  }
});
