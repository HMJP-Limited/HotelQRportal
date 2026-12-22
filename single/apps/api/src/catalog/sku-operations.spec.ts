import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { requestSchema } from './sku-operations.js';
const item = randomUUID();
it('rejects stock lines that lack a balance revision or have impossible quantities', () => {
  const parse = (quantity: number, revision?: number) =>
    requestSchema.safeParse({
      kind: 'count',
      note: 'shift',
      lines: [{ item, source: 'shared', quantity, revision }],
    }).success;
  expect(parse(0, 0)).toBe(true);
  expect(parse(3)).toBe(false);
  expect(parse(-1, 2)).toBe(false);
  expect(parse(0.5, 2)).toBe(false);
});
it('validates receipt calendar dates and never accepts a caller supplied reviewer', () => {
  const v = { kind: 'resolve', decision: 'receive', id: randomUUID(), lot: 'A3', revision: 4 };
  expect(requestSchema.safeParse({ ...v, expires: '2027-02-29' }).success).toBe(false);
  expect(requestSchema.safeParse({ ...v, expires: '2028-02-29' }).success).toBe(true);
  expect(requestSchema.safeParse({ ...v, reviewer: item }).success).toBe(false);
});
it('validates scheduled prices in minor units', () => {
  const parse = (basePriceMinor: number) =>
    requestSchema.safeParse({
      kind: 'price',
      approval: true,
      products: [{ menuItemId: item, expectedRevision: 1, basePriceMinor }],
    }).success;
  expect(parse(109900)).toBe(true);
  expect(parse(-1)).toBe(false);
  expect(parse(2.5)).toBe(false);
});
