import { describe, expect, it } from 'vitest';
import { SystemFinanceQuerySchema } from '@hotelqr/contracts';
import { minor } from './system-finance.js';
describe('system finance report boundaries', () => {
  it('accepts inclusive date ranges and rejects invalid, reversed, future or unbounded inputs', () => {
    const valid = { from: '2026-11-01', to: '2026-11-03' };
    expect(SystemFinanceQuerySchema.parse(valid)).toMatchObject({ currency: 'NGN', budgetPage: 1 });
    for (const patch of [
      { from: '2026-02-30' },
      { from: '2026-11-04' },
      { to: '2099-01-01' },
      { from: '2020-01-01' },
      { currency: 'INVALID' },
      { budgetPage: ['1', '2'] },
      { outletId: '11111111-1111-4111-8111-111111111111' },
      { foreignScope: true },
    ])
      expect(SystemFinanceQuerySchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
  it('never rounds an unsafe aggregate and preserves negative closeout values', () => {
    expect(minor(-123)).toBe(-123n);
    expect(minor(null)).toBe(0n);
    expect(() => minor(Number.MAX_SAFE_INTEGER + 1)).toThrow();
  });
});
