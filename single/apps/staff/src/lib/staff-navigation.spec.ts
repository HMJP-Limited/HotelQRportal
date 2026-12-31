import { STAFF_PORTAL_PAGES } from '@hotelqr/contracts';
import { describe, expect, it } from 'vitest';
import { staffNavigation, sidebarGroup, isHotelOwner, staffRoleLabel } from './staff-navigation.js';
import { storePages } from './store-pages.js';
import { policyPath, viewFor, canSee, accessPages } from './portal-policy.js';
import type { StaffIdentity } from './auth.js';
const user = (role: string, outletId?: string): StaffIdentity => ({
  id: 'person',
  name: 'Person',
  email: 'person@example.test',
  roles: [{ role, propertyId: 'property', outletId }],
});
const paths = (person: StaffIdentity) =>
  staffNavigation(person)
    .filter((p) => p.group !== 'Team & service')
    .map((item) => item.to);
it('limits team pages to authorised roles and matching hotel grants', () => {
  const desk = (role: string) =>
    staffNavigation(user(role))
      .filter((p) => p.group === 'Team & service')
      .map((p) => p.to);
  expect(desk('supervisor')).toEqual([
    '/my-shifts',
    '/shift-handover',
    '/notifications',
    '/stock-requests',
  ]);
  expect(desk('kitchen')).toEqual([
    '/my-shifts',
    '/shift-handover',
    '/notifications',
    '/stock-requests',
  ]);
  expect(desk('runner')).toContain('/service-dispatch');
  expect(desk('accountant')).toContain('/approvals');
  expect(desk('unknown')).toHaveLength(0);
  const clerk = {
    ...user('bar'),
    grants: [{ propertyId: 'property', outletId: 'bar', tasks: ['dispatch.manage' as const] }],
  };
  expect(canSee(clerk, '/service-dispatch', 'property', 'bar')).toBe(true);
  expect(canSee(clerk, '/service-dispatch', 'property', 'other')).toBe(false);
});
describe('staff navigation access policy', () => {
  it.each([
    [
      'front_desk',
      [
        '/',
        '/assisted-orders',
        '/assisted-orders/table-checks',
        '/greetings',
        '/security',
        '/reception',
      ],
    ],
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
        '/assisted-orders/table-checks',
        '/kds',
        '/runner',
        '/all-orders',
        '/manager',
        '/finance',
        '/restaurant',
        '/greetings',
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
  it('whole owners can open every page including assisted ordering', () => {
    expect(paths(user('group_admin'))).toEqual([
      ...STAFF_PORTAL_PAGES.map((page) => page.to),
      '/reception',
    ]);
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

describe('Store & Inventory navigation', () => {
  it('only shows the direct links when the inventory query permits them', () => {
    const operator = user('waiter');
    const stores = (enabled: boolean) =>
      staffNavigation(operator, true, enabled).filter((p) => p.group === 'Store & Inventory');
    expect(stores(false)).toEqual([]);
    expect(stores(true).map((i) => i.to)).toEqual(storePages.map((p) => p.to));
    expect(new Set(storePages.map((p) => p.to)).size).toBe(8);
  });
  it.each(storePages)('uses the hotel inventory policy on $label', (page) => {
    const operator: StaffIdentity = {
      ...user('runner'),
      grants: [{ propertyId: 'A', tasks: ['stock.manage'] }],
    };
    expect(viewFor(page.to)).toBe('inventory');
    expect(accessPages[page.to]).toBe(page.label);
    expect(policyPath(page.to)).toBe('/management/inventory');
    expect(canSee(operator, page.to, 'A')).toBe(true);
    expect(canSee(operator, page.to, 'B')).toBe(false);
    expect(canSee(operator, '/management/catalogue/sku', 'A')).toBe(false);
  });
});

it('groups sidebar links independently of mobile workspaces', () => {
  const items = staffNavigation(user('group_admin')).filter((i) => i.group === 'Operations');
  expect(items.map(sidebarGroup)).toContain('Orders & payments');
  expect(items.map(sidebarGroup)).toContain('Finance & reports');
});

it('management blocks order taking even with a second operational assignment or task', () => {
  for (const role of ['manager', 'director', 'accountant', 'property_admin', 'supervisor']) {
    const actor = {
      ...user(role),
      roles: [...user(role).roles, ...user('cashier').roles],
      grants: [{ propertyId: 'property', tasks: ['orders.take' as const] }],
    };
    for (const path of ['/my-balances', '/assisted-orders'])
      expect(canSee(actor, path, 'property')).toBe(false);
  }
  expect(
    canSee({ ...user('cashier'), ...{ supervisor: true } }, '/assisted-orders', 'property'),
  ).toBe(false);
  expect(canSee(user('cashier'), '/my-balances', 'property')).toBe(true);
  const owner = {
    ...user('group_admin'),
    roles: [...user('group_admin').roles, ...user('cashier').roles],
  };
  for (const path of ['/my-balances', '/assisted-orders'])
    expect(canSee(owner, path, 'property')).toBe(true);
});
it('protects the reception URL by hotel, assignment scope and live task grants', () => {
  expect(canSee(user('front_desk'), '/reception', 'property')).toBe(true);
  expect(canSee(user('front_desk'), '/reception', 'foreign')).toBe(false);
  expect(canSee(user('front_desk', 'bar'), '/reception')).toBe(false);
  const delegate = user('runner');
  delegate.grants = [{ propertyId: 'property', tasks: ['reception.view'] }];
  expect(canSee(delegate, '/reception', 'property')).toBe(true);
  delegate.grants = [];
  expect(canSee(delegate, '/reception', 'property')).toBe(false);
});
