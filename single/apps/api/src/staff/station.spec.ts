import { describe, it, expect } from 'vitest';
import { rights, change } from './station.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
describe('station policies', () => {
  const actor = (role: string, outletId: string | null = 'a') =>
    ({ roles: [{ role, propertyId: 'hotel', outletId }] }) as StaffUserData;
  it('denies cross-property and cross-outlet data, including malformed owner assignments', () => {
    for (const role of ['manager', 'cashier', 'property_admin', 'kitchen', 'runner']) {
      expect(() => rights(actor(role), 'hotel', 'b')).toThrow();
      expect(() => rights(actor(role), 'other', 'a')).toThrow();
    }
    expect(() => rights(actor('group_admin'), 'hotel', 'a')).toThrow();
  });
  it('separates payment access, supervision and property inventory', () => {
    expect(rights(actor('accountant'), 'hotel', 'a')).toEqual({
      finance: true,
      lead: false,
      stock: false,
    });
    expect(rights(actor('property_admin'), 'hotel', 'a').stock).toBe(false);
    expect(rights(actor('group_admin', null), 'hotel', 'a').stock).toBe(true);
  });
  it('rejects arbitrary push destinations and pre-scored training', () => {
    expect(change.safeParse({ type: 'test', token: 'x' }).success).toBe(false);
    expect(change.safeParse({ type: 'assessment', score: 5 }).success).toBe(false);
  });
});
it('accepts a full hotel worksheet and rejects an oversized request', () => {
  const id = 'd8977493-63a9-4322-8778-301be5b0aede';
  const line = { id, source: 'shared', expected: 1, quantity: 1, revision: 1, at: Date.now() };
  const data = {
    type: 'stocktake',
    id,
    previous: null,
    rows: Array(500).fill(line),
    status: 'draft',
    note: 'drinks',
  };
  expect(change.safeParse(data).success).toBe(true);
  expect(change.safeParse({ ...data, rows: [...data.rows, line] }).success).toBe(false);
});
