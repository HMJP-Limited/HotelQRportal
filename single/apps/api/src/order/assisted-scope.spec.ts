import { describe, expect, it } from 'vitest';
import { assistedOutletScope } from './assisted-scope.js';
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
