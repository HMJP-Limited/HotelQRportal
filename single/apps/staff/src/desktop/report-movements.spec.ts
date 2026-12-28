import { expect, it } from 'vitest';
import { itemCounts, stockDetails, splitSections } from './item-counts.js';
it('includes unsold transfers without adding sales or counting received stock twice', () => {
  const stock = {
    sku: 'E',
    stockOutlet: 'Pool',
    before: 12,
    added: 0,
    transferredOut: 5,
    after: 7,
  };
  const row = { name: 'Exotic', qty: 0, amount: 0, stock };
  const report = itemCounts([
    row,
    {
      ...row,
      stock: {
        ...stock,
        stockOutlet: 'Inner',
        before: 1,
        added: 5,
        transferredOut: 0,
        transferredIn: 5,
        after: 6,
      },
    },
  ]);
  expect(report.totals.total).toBe(0);
  expect(report.lines.map((l) => stockDetails(l.stock))).toEqual([
    'Transfer out -5',
    'In ADDED (transfer) +5',
  ]);
});
it('separates net split sales and unpaid balances by source before combining', () => {
  const b = {
    number: 'A',
    at: '',
    amount: 100,
    due: 20,
    status: 'placed',
    split: true,
    splitSource: 'Pool',
  };
  const groups = splitSections([
    b,
    { ...b, splitSource: 'Inner', due: 0 },
    { ...b, amount: 90 },
    { ...b, split: false },
    { ...b, method: 'owner_internal' },
    { ...b, status: 'voided' },
  ]);
  expect(groups.map((g) => g.rows.map((r) => r.value))).toEqual([
    [100, 100, 190, 290],
    [20, 0, 40, 40],
  ]);
  expect(groups[1]?.rows[2]?.label).toBe('From Pool (2)');
  expect(splitSections([{ ...b, due: undefined }])).toHaveLength(1);
  expect(splitSections([{ ...b, split: false }])).toEqual([]);
});
