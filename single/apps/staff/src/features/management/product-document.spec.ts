import { expect, it } from 'vitest';
import { productDocument } from './product-document.js';
import type { MenuItem, Outlet, Property } from './types.js';

const property = { name: 'Hotel', baseCurrency: 'NGN', timeZone: 'Africa/Lagos' } as Property;
const outlets = ['Bar', 'Rooms', 'Restaurant'].map((id) => ({
  id,
  nameI18n: { en: id },
})) as Outlet[];
const product = {
  sku: 'TEST',
  baseNameI18n: { en: 'Water' },
  basePriceMinor: 150000,
  isActive: true,
  outletMenuItems: outlets.map((o) => ({
    outletId: o.id,
    priceMinor: 150000,
    currency: 'NGN',
    isAvailable: true,
  })),
} as MenuItem;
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
