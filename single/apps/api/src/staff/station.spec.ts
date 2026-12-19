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
