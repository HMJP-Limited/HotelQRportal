import { expect, it } from 'vitest';
import { replay, valueFifo } from './fifo.js';
it('keeps receipt costs across a transfer and consumes the oldest units first', () => {
  const at = new Date();
  const lots = replay([
    { key: 'A', event: '1', kind: 'receipt', qty: 10, closing: 10, cost: 100, at },
    { key: 'A', event: '2', kind: 'receipt', qty: 20, closing: 30, cost: 200, at },
    { key: 'A', event: '3', kind: 'transfer', qty: -14, closing: 16, cost: 170, at },
    { key: 'B', event: '3:in', kind: 'transfer_in', qty: 14, closing: 14, cost: 170, at },
  ]);
  const bar = lots.get('B')!;
  expect(valueFifo(bar, 14, -12, undefined, undefined, false).amount).toBe(1400);
  expect(valueFifo(bar, 14, 0, undefined, undefined, true).amount).toBe(1800);
  expect(valueFifo(lots.get('A')!, 16, 0, undefined, undefined, true).amount).toBe(3200);
});
it('flags missing opening costs and prevents negative issues', () => {
  expect(valueFifo([], 5, 0, undefined, 99, true).missing).toBe(true);
  expect(valueFifo([], 5, 0, 100, undefined, true).amount).toBe(500);
  expect(() => valueFifo([], 5, -6, 100, undefined, false)).toThrow();
});
