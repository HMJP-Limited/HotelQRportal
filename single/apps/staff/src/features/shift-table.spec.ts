import { expect, it } from 'vitest';
import { shiftRows } from './shift-table.js';
it('matches amounts with or without currency formatting, order numbers and multiple terms, sorts numerically', () => {
  const entries = [
    { cells: ['00276-A', 'Inner Bar', 2500], search: 'Not Paid' },
    { cells: ['00233-A', 'Restaurant', 16000], search: 'Paid' },
  ];
  for (const q of ['2500', '₦2,500.00', 'NGN 2,500', '00276', 'bar Not paid'])
    expect(shiftRows(entries, q, 2, true)).toEqual([entries[0]]);
  expect(shiftRows(entries, 'paid', 2, true)).toEqual([entries[1]]);
  expect(shiftRows(entries, '', 2, true)).toEqual([...entries].reverse());
  expect(shiftRows(entries, '', 2, false)).toEqual(entries);
});
