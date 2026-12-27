import { it, expect } from 'vitest';
import { scanCount, countCatalogue, countAccess } from './count-sheet';
it('keeps counts at the supplier, respects access and converts active packs once', () => {
  const data = {
    access: { stock: true },
    products: [
      {
        id: 'one',
        name: 'Water',
        sku: 'DR01',
        active: true,
        tracked: true,
        offers: ['restaurant', 'bar'].map((outletId) => ({
          outletId,
          stockMode: 'outlet',
          routed: true,
          supplyLocation: 'bar',
          assigned: true,
        })),
      },
    ],
    links: [{ code: 'BOX24', item_id: 'one', state: 'active', details: { units: 24 } }],
  };
  expect(countCatalogue(data, 'restaurant')).toEqual([]);
  expect(countCatalogue({ ...data, access: { stock: false } }, 'bar')).toEqual([]);
  const items = countCatalogue(data, 'bar');
  expect(scanCount(items, 'dr01')?.units).toBe(1);
  expect(scanCount(items, 'box24')?.units).toBe(24);
  expect(scanCount([...items, ...items], 'box24')).toBeUndefined();
  data.links[0]!.state = 'retired';
  expect(scanCount(countCatalogue(data, 'bar'), 'box24')).toBeUndefined();
});
it('requires current operator and station and limits offline list age', () => {
  const data = { key: 'a', at: 100, catalogue: [] };
  expect(countAccess(data, 'a', 100)).toBe(true);
  expect(countAccess(data, 'a', 99)).toBe(false);
  expect(countAccess(data, 'b', 101)).toBe(false);
  expect(countAccess(data, 'a', 100 + 28800000)).toBe(false);
});
