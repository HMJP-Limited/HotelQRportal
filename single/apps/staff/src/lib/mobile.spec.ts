import { expect, it } from 'vitest';
import { staffNavigation } from './staff-navigation.js';
import { preferred, mobileWorkspaces, mobileTabs } from './mobile.js';
const user = (...roles: string[]) => ({
  id: 'person',
  name: 'Test',
  email: 'test@example.invalid',
  roles: roles.map((role) => ({
    role,
    propertyId: 'hotel',
    outletId: role === 'group_admin' ? null : 'outlet',
  })),
});
it.each([
  ['kitchen', '/kds'],
  ['waiter', '/assisted-orders'],
  ['bar', '/kds'],
  ['runner', '/runner'],
  ['manager', '/manager'],
  ['property_admin', '/'],
  ['cashier', '/assisted-orders/cashier'],
  ['accountant', '/finance'],

  ['group_admin', '/'],
] as const)('opens the appropriate %s station', (role, path) => {
  const identity = user(role);
  expect(preferred(identity).to).toBe(path);
  const links = mobileWorkspaces(identity).map((w) => w.to);
  expect(links).toEqual(
    staffNavigation(identity)
      .filter((w) => w.group === 'Operations')
      .map((w) => w.to),
  );
  const tabs = mobileTabs(identity).map((w) => w.to);
  expect(tabs).toContain(path);
  expect(tabs[0]).toBe('/');
  expect(tabs.length).toBeLessThanOrEqual(4);
  expect(tabs.every((path) => links.includes(path))).toBe(true);
  expect(new Set(tabs).size).toBe(tabs.length);
  expect(mobileWorkspaces(user(role)).some((w) => w.title === 'Till')).toBe(
    role === 'cashier' || role === 'group_admin',
  );
});
it('revalidates preferences when a role is removed', () => {
  expect(preferred(user('runner', 'kitchen'), '/runner').to).toBe('/runner');
  expect(preferred(user('kitchen'), '/runner').to).toBe('/kds');
});

it('keeps cashier oversight without ordering on mixed management assignments', () => {
  const combined = user('manager', 'cashier', 'kitchen');
  expect(mobileTabs(combined).map((w) => w.to)).toEqual([
    '/',
    '/assisted-orders/cashier',
    '/assisted-orders/table-checks',
    '/manager',
  ]);
  expect(mobileTabs(user('bar')).map((w) => w.title)).toEqual(['Home', 'Bar']);
});

it('opens Reception over saved POS stations and denies ordering even with an old grant', async () => {
  const desk = {
    ...user('front_desk'),
    roles: [{ role: 'front_desk', propertyId: 'hotel', outletId: null }],
    grants: [{ propertyId: 'hotel', tasks: ['orders.take' as const] }],
  };
  const { mobileStart, loginStart } = await import('./mobile.js');
  const { canSee } = await import('./portal-policy.js');
  expect(mobileStart(desk)).toBe('/reception');
  expect(await loginStart(desk)).toBe('/reception');
  for (const saved of ['/', '/assisted-orders', '/assisted-orders/cashier', '/kds'])
    expect(preferred(desk, saved).to).toBe('/reception');
  for (const identity of [
    desk,
    { ...desk, roles: [...desk.roles, ...user('cashier').roles] },
    user('front_desk'),
  ]) {
    for (const path of [
      '/assisted-orders',
      '/assisted-orders/cashier',
      '/assisted-orders/table-checks',
      '/split-sales',
      '/my-orders',
      '/summary',
      '/transactions',
      '/finance',
    ])
      expect(canSee(identity, path)).toBe(false);
  }
  expect(mobileTabs(desk).map((x) => x.to)).toContain('/reception-folios');
  expect(mobileStart(user('front_desk'))).toBe('/security');
});
