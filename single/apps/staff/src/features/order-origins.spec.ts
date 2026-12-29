import { expect, it } from 'vitest';
import { orderOrigins } from './order-origins.js';
import { elapsed } from './shared-bill.js';
it('counts Executive orders separately without counting their value as sales', () => {
  const bill = { status: 'placed', number: 'A', outlet: 'Restaurant', amount: 500, at: '' };
  expect(
    orderOrigins([
      bill,
      { ...bill, number: 'B', split: true, originName: 'Bar' },
      { ...bill, number: 'C', method: 'owner_internal' },
      { ...bill, status: 'cancelled' },
      { ...bill, number: 'Request 2345' },
      { ...bill, counted: false },
    ]),
  ).toEqual([
    { name: 'Restaurant', direct: 1, split: 0, exec: 1, total: 2, sales: 500 },
    { name: 'Bar', direct: 0, split: 1, exec: 0, total: 1, sales: 500 },
  ]);
  expect(orderOrigins([bill])[0]?.total).toBe(1);
  expect(orderOrigins([])).toEqual([]);
});
it('formats long waits without losing minutes', () => {
  expect(elapsed(2103 * 60)).toBe('35h 3m');
  expect(elapsed(90)).toBe('1 min');
});
