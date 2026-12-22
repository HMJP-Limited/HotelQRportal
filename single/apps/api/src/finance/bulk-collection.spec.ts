import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { batchInfo, dueLine, reviewed } from './bulk-collection.js';

const rows = [2, 1].map((n) => ({
  orderId: '00000000-0000-4000-8000-00000000000' + n,
  amountMinor: n * 500,
  revision: 1,
}));

describe('Cashier batch review', () => {
  it('locks distinct orders in a consistent order without changing the review list', () => {
    const [first, second] = rows;
    expect(reviewed(rows, 1500)).toEqual([second, first]);
    expect(rows).toEqual([first, second]);
  });

  it('rejects repeated bills even if the total matches', () => {
    expect(() => reviewed([rows[0]!, rows[0]!], 2000)).toThrow(ConflictException);
  });

  it('requires explicit verification and an exact total', () => {
    const batch = { batchId: rows[0]!.orderId, currency: 'NGN', totalMinor: 1500 };
    expect(batchInfo.safeParse(batch).success).toBe(false);
    expect(batchInfo.safeParse({ ...batch, verified: false }).success).toBe(false);
    expect(batchInfo.safeParse({ ...batch, verified: true }).success).toBe(true);
    expect(() => reviewed(rows, 1499)).toThrow(ConflictException);
  });

  it('requires a revision and a positive whole minor unit balance', () => {
    expect(dueLine.safeParse(rows[0]).success).toBe(true);
    for (const change of [{ revision: 0 }, { amountMinor: 0 }, { amountMinor: 0.5 }]) {
      expect(dueLine.safeParse({ ...rows[0], ...change }).success).toBe(false);
    }
  });
});
