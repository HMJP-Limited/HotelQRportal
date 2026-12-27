import { it, expect } from 'vitest';
import { divide, allowed, settlementPolicy } from './settlement.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

it('reconciles the exact guest payment including odd kobo', () => {
  expect(divide(800001, [1500000, 900000])).toEqual([500001, 300000]);
  expect(divide(1, [100, 100, 100])).toEqual([1, 0, 0]);
  expect(divide(0, [0, 0])).toEqual([0, 0]);
});
it('never overallocates an outstanding amount at the supported integer limit', () => {
  const weights = [1499999999, 599999999, 1];
  for (const n of [1, 100, 11111111, 1000000001, 2099999998, 2099999999]) {
    const result = divide(n, weights);
    expect(result.reduce((s, v) => s + v, 0)).toBe(n);
    expect(result.every((v, i) => v >= 0 && v <= weights[i]!)).toBe(true);
  }
});
it('keeps preparation, assignment and collection distinct and scoped', () => {
  const actor = (role: string) =>
    ({
      id: 'a',
      name: 'a',
      email: '',
      propertyId: 'p',
      roles: [{ role, propertyId: 'p', outletId: 'bar' }],
    }) as StaffUserData;
  expect(allowed(actor('kitchen'), 'p', 'bar', 'claim')).toBe(false);
  expect(allowed(actor('bar'), 'p', 'bar', 'collect')).toBe(false);
  expect(allowed(actor('waiter'), 'p', 'bar', 'claim')).toBe(true);
  expect(allowed(actor('cashier'), 'p', 'bar', 'manage')).toBe(false);
  expect(allowed(actor('cashier'), 'p', 'bar', 'collect')).toBe(true);
  expect(allowed(actor('manager'), 'p', 'bar', 'manage')).toBe(true);
  expect(allowed(actor('manager'), 'p', 'bar', 'claim')).toBe(false);
  expect(allowed({ ...actor('cashier'), supervisor: true }, 'p', 'bar', 'claim')).toBe(false);
  const mixed = {
    ...actor('cashier'),
    roles: [...actor('cashier').roles, ...actor('manager').roles],
  };
  expect(allowed(mixed, 'p', 'bar', 'claim')).toBe(false);
  expect(allowed(mixed, 'p', 'bar', 'read')).toBe(true);
  expect(allowed(actor('manager'), 'p', 'other', 'manage')).toBe(false);
  expect(allowed(actor('group_admin'), 'other', 'bar', 'manage')).toBe(false);
});
it('applies individual switches without changing the other settlement controls', () => {
  expect(settlementPolicy.parse({ autoAssign: false, partial: false })).toMatchObject({
    autoAssign: false,
    partial: false,
    crossOutlet: true,
    portions: true,
    claimOnAccept: true,
  });
  expect(settlementPolicy.safeParse({ partial: 'true' }).success).toBe(false);
});
