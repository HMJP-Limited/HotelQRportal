import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { teamScope } from './team-scope.js';

const role = (role: string, outletId?: string) => ({ role, propertyId: 'hotel', outletId });
describe('Staff management boundaries', () => {
  it('does not inherit administrative access from operational and reporting groups', () => {
    for (const r of ['cashier', 'supervisor', 'waiter', 'accountant'])
      expect(() => teamScope([role(r)], 'hotel')).toThrow(ForbiddenException);
    expect(() => teamScope([role('group_admin')], 'other')).toThrow(ForbiddenException);
  });
  it('keeps Director access read-only and excludes hidden identities', () => {
    const d = teamScope([role('director', 'bar')], 'hotel');
    expect(d.assignable).toEqual([]);
    expect(d.visibleUser).toMatchObject({
      isTestAccount: false,
      roleAssignments: { none: { role: 'group_admin' } },
    });
    expect(d.visible).toMatchObject({ outletId: { in: ['bar'] } });
    expect(() => d.checkGrant('bar', 'bar')).toThrow();
  });
  it('does not enlarge manager scope through a second operating role', () => {
    const m = teamScope([role('manager', 'bar'), role('cashier')], 'hotel');
    m.checkGrant('waiter', 'bar');
    for (const v of ['manager', 'group_admin', 'director', 'property_admin', 'accountant'])
      expect(() => m.checkGrant(v, 'bar')).toThrow();
    expect(() => m.checkGrant('waiter', null)).toThrow();
    expect(() => m.checkGrant('cashier', 'restaurant')).toThrow();
  });
  it('restricts the live testing directory to property-wide super administrators', () => {
    for (const r of ['manager', 'property_admin', 'director'])
      expect(() => teamScope([role(r)], 'hotel', true)).toThrow();
    expect(() => teamScope([role('group_admin', 'bar')], 'hotel', true)).toThrow();
    const t = teamScope([role('group_admin')], 'hotel', true);
    expect(t.visibleUser.isTestAccount).toBe(true);
    expect(() => t.checkGrant('group_admin', null)).toThrow();
  });
});
