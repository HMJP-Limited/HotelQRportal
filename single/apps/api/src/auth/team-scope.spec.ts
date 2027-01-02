import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { teamScope } from './team-scope.js';

const role = (role: string, outletId?: string) => ({ role, propertyId: 'hotel', outletId });
describe('Staff management boundaries', () => {
  it('limits Front Desk assignments to property-wide Reception', () => {
    const a = teamScope([role('group_admin')], 'hotel');
    expect(() => a.checkGrant('front_desk', 'bar')).toThrow(ForbiddenException);
    a.checkGrant('front_desk', null);
    a.checkGrant('cashier', 'bar');
  });
  it('does not inherit administrative access from operational and reporting groups', () => {
    for (const r of ['cashier', 'supervisor', 'waiter'])
      expect(() => teamScope([role(r)], 'hotel')).toThrow(ForbiddenException);
    expect(() => teamScope([role('group_admin')], 'other')).toThrow(ForbiddenException);
  });
  it('offers a scoped, read-only directory to accountants and explicit grants', () => {
    const grant = { propertyId: 'hotel', outletId: 'bar', tasks: ['team.read' as const] };
    for (const d of [
      teamScope([role('accountant', 'bar')], 'hotel'),
      teamScope([role('waiter', 'bar')], 'hotel', false, [grant]),
    ]) {
      expect(d.readOnly).toBe(true);
      expect(d.assignable).toEqual([]);
      expect(d.visible).toMatchObject({ outletId: { in: ['bar'] } });
      expect(d.canViewContact([{ outletId: 'bar' }])).toBe(false);
      expect(() => d.checkGrant('cashier', 'bar')).toThrow();
    }
    expect(() =>
      teamScope([role('waiter')], 'hotel', false, [{ ...grant, propertyId: 'other' }]),
    ).toThrow();
    expect(() => teamScope([role('accountant')], 'hotel', true)).toThrow();
  });
  it('does not convert a wider read scope into management authority', () => {
    const m = teamScope([role('manager', 'bar'), role('accountant')], 'hotel');
    expect(m.full).toBe(true);
    expect(m.manageFull).toBe(false);
    expect(m.canViewContact([{ outletId: 'rooms' }])).toBe(false);
    expect(m.canViewContact([{ outletId: 'bar' }])).toBe(true);
    expect(() => m.checkGrant('waiter', null)).toThrow();
    expect(() => m.checkGrant('waiter', 'rooms')).toThrow();
    m.checkGrant('waiter', 'bar');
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
