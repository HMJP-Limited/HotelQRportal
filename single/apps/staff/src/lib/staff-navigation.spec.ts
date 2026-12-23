import { STAFF_PORTAL_PAGES } from '@hotelqr/contracts';
import { describe, expect, it } from 'vitest';
import { staffNavigation, isHotelOwner, staffRoleLabel } from './staff-navigation.js';
import type { StaffIdentity } from './auth.js';
const user = (role: string, outletId?: string): StaffIdentity => ({
  id: 'person',
  name: 'Person',
  email: 'person@example.test',
  roles: [{ role, propertyId: 'property', outletId }],
});
const paths = (person: StaffIdentity) => staffNavigation(person).map((item) => item.to);
describe('staff navigation access policy', () => {
  it.each([
    ['front_desk', ['/', '/assisted-orders', '/assisted-orders/table-checks', '/security']],
    ['kitchen', ['/', '/kds', '/security']],
    ['bar', ['/', '/kds', '/security']],
    ['waiter', ['/', '/assisted-orders', '/assisted-orders/table-checks', '/runner', '/security']],
    ['runner', ['/', '/runner', '/security']],
    ['accountant', ['/', '/finance', '/security']],
    [
      'cashier',
      [
        '/',
        '/assisted-orders',
        '/assisted-orders/cashier',
        '/assisted-orders/table-checks',
        '/security',
      ],
    ],
    [
      'manager',
      [
        '/',
        '/assisted-orders',

        '/assisted-orders/table-checks',
        '/kds',
        '/runner',
        '/all-orders',
        '/manager',
        '/finance',
        '/restaurant',
        '/reports',
        '/security',
      ],
    ],
  ])('%s retains its existing pages', (role, expected) => {
    expect(paths(user(role as string))).toEqual(expected);
  });
  it('property administrators manage the catalogue but do not inherit the runner role', () => {
    const visible = paths(user('property_admin'));
    expect(visible).toContain('/management/dishes');
    expect(visible).toContain('/management/qr-cards');
    expect(visible).toContain('/finance');
    expect(visible).not.toContain('/runner');
  });
  it('unrestricted owners inherit the operational pages except the cashier workspace', () => {
    expect(paths(user('group_admin'))).toEqual(
      STAFF_PORTAL_PAGES.filter((p) => p.to !== '/assisted-orders/cashier').map((page) => page.to),
    );
    expect(paths(user('group_admin', 'outlet'))).toEqual(['/', '/security']);
    expect(isHotelOwner(user('group_admin', 'outlet'))).toBe(false);
    expect(paths(user('unknown'))).toEqual(['/', '/security']);
  });
  it('combines assigned roles without treating the account as an owner', () => {
    const person = user('bar');
    person.roles.push(...user('waiter').roles);
    expect(paths(person)).toEqual([
      '/',
      '/assisted-orders',

      '/assisted-orders/table-checks',
      '/kds',
      '/runner',
      '/security',
    ]);
    expect(isHotelOwner(person)).toBe(false);
    expect(staffRoleLabel(person)).toBe('Bar team');
  });
});

it('shows SKU & Barcodes in Product Catalogue only when the API grants access', () => {
  const staff = user('waiter', 'outlet');
  expect(paths(staff)).not.toContain('/management/catalogue/sku');
  const catalogue = staffNavigation(staff, true).filter((p) => p.group === 'Product Catalogue');
  expect(catalogue).toMatchObject([{ to: '/management/catalogue/sku', label: 'SKU & Barcodes' }]);
});
