import { describe, expect, it } from 'vitest';
import { assistedOutletScope, documentScope } from './assisted-scope.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const scope = (roles: StaffUserData['roles']) =>
  assistedOutletScope({
    id: 'person',
    name: 'Person',
    email: 'p@example.test',
    propertyId: 'hotel',
    roles,
  });
describe('assisted order outlet scope', () => {
  it('keeps the role and outlet on the same assignment', () => {
    expect(
      scope([
        { role: 'waiter', propertyId: 'hotel', outletId: 'restaurant' },
        { role: 'kitchen', propertyId: 'hotel' },
      ]),
    ).toEqual({ OR: [{ propertyId: 'hotel', id: 'restaurant' }] });
  });
  it('requires an unrestricted owner assignment', () => {
    expect(scope([{ role: 'group_admin', propertyId: 'hotel', outletId: 'restaurant' }])).toEqual({
      OR: [],
    });
    expect(scope([{ role: 'group_admin', propertyId: 'hotel' }])).toEqual({
      OR: [{ propertyId: 'hotel' }],
    });
  });
});
describe('order documents', () => {
  const actor: StaffUserData = {
    id: 'person',
    name: 'Person',
    email: 'p@example.test',
    propertyId: 'hotel',
    roles: [
      { role: 'bar', propertyId: 'hotel', outletId: 'pool' },
      { role: 'kitchen', propertyId: 'hotel', outletId: 'restaurant' },
      { role: 'accountant', propertyId: 'hotel', outletId: 'club' },
    ],
  };
  it.each([
    ['kot', 'restaurant'],
    ['bot', 'pool'],
    ['reconciliation', 'club'],
  ])('limits %s to its own role assignment', (kind, id) => {
    expect(documentScope(actor, kind)).toEqual({ OR: [{ propertyId: 'hotel', id }] });
  });
  it('does not grant sales documents through station tickets or reconciliation', () => {
    for (const kind of [undefined, 'sales', 'check', 'refund'])
      expect(documentScope(actor, kind)).toEqual({ OR: [] });
  });
});
