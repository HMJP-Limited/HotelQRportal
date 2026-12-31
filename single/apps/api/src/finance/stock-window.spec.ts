import { it, expect } from 'vitest';
import { withClosingStock } from './stock-window.js';

it('counts additions once and subtracts just the displayed regular and executive units', () => {
  const stock = { sku: 'W', stockOutlet: 'Pool', before: 25, added: 36, after: 999 };
  const sale = { name: 'Water', executive: false, qty: 19, stock };
  const rows = withClosingStock([
    sale,
    { ...sale, name: 'Internal · Water', executive: true, qty: 3 },
    { ...sale, stock: { ...stock, stockOutlet: 'Inner', added: 0 } },
    { ...sale, stock: { ...stock, sku: 'W2', before: 1, added: 0 } },
    { ...sale, stock: { ...stock, sku: 'W3', before: null } },
    { ...sale, stock: undefined },
  ]);
  expect(rows.map((r) => r.stock?.after)).toEqual([39, 39, 6, -18, null, undefined]);
  expect(withClosingStock([sale])[0]!.stock.after).toBe(42);
  expect(stock.after).toBe(999);
});
