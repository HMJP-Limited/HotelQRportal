import { describe, it, expect } from 'vitest';
import {
  STAFF_ACCESS_GROUPS,
  STAFF_PORTAL_PAGES,
  canOpenStaffPage,
} from '../../../packages/contracts/src/staff-permissions';
import { AssistedPlacementSchema } from '../../../packages/contracts/src/schemas/assisted-order';
import { navigation, scope, cash, replayable, buildLine, orderTotals, freshIds } from './policy';
const outlet = {
  id: '11111111-2222-4222-8222-123456789012',
  propertyId: 'hotel',
  nameI18n: { en: 'Pool' },
  isAcceptingOrders: true,
};
const role = (role: string, outletId: string | null = outlet.id) => ({
  propertyId: 'hotel',
  outletId,
  role,
});
const user = {
  id: 'u',
  email: '',
  name: '',
  roles: [role('waiter'), role('cashier', 'elsewhere')],
};
describe('Access boundary', () => {
  it.each([...STAFF_ACCESS_GROUPS, { role: 'manager' }])(
    'matches staff page policy for $role',
    ({ role: r }) => {
      const u = { ...user, roles: [role(r, null)] };
      expect(scope(u, outlet).pages).toEqual(
        STAFF_PORTAL_PAGES.filter(
          (p) => canOpenStaffPage(u, p) || (r === 'manager' && p.to === '/restaurant'),
        ),
      );
      if (r !== 'group_admin')
        expect(scope(u, { ...outlet, propertyId: 'another' }).pages).toHaveLength(0);
    },
  );
  it('keeps cashier access within its outlet and honours the hotel owner override', () => {
    expect(scope(user, outlet).has('cashier')).toBe(false);
    expect(scope(user, { ...outlet, id: 'elsewhere' }).has('cashier')).toBe(true);
    expect(scope({ ...user, roles: [role('group_admin', null)] }, outlet).has('cashier')).toBe(
      true,
    );
    expect(scope(user, { ...outlet, id: 'third' }).pages).toHaveLength(0);
  });
});
const id = '22222222-2222-4222-8222-123456789012';
const item = {
  id,
  name: 'Rice',
  priceMinor: 10000,
  modifierGroups: [
    { min: 1, max: 1, type: 'single', id, options: [{ name: 'Sauce', id, priceDeltaMinor: 750 }] },
  ],
};
const entry = buildLine(item, { [id]: 1 }, 2, '').entry;
const body = {
  items: [entry],
  requestId: id,
  outletId: outlet.id,
  payment: { method: cash },
  destination: { kind: 'pickup' },
  expectedTotalMinor: 23500,
};
const job = { id, body, outlet: outlet.id, user: 'u' };
it('matches assisted placement contract and shared inclusive VAT', () => {
  expect(AssistedPlacementSchema.parse(body)).toEqual(body);
  expect(
    orderTotals([{ linePriceMinor: entry.unitPriceMinor * entry.quantity }], {
      vatRate: 0.075,
      serviceChargeRate: 0.1,
    }),
  ).toMatchObject({ total: '23500', ofWhichVat: '1500', serviceCharge: '2000' });
  expect(() => buildLine(item, {}, 1, '')).toThrow();
  expect(() => buildLine(item, { [id]: 2 }, 1, '')).toThrow();
});
it('prevents outbox replay after user, outlet, role, request or method change', () => {
  expect(replayable(job, user, outlet)).toBe(true);
  expect(replayable(job, { ...user, roles: [role('bar')] }, outlet)).toBe(false);
  for (const changed of [
    { user: 'x' },
    { id: 'x' },
    { outlet: 'x' },
    { body: { ...body, outletId: 'x' } },
    { body: { ...body, payment: { method: 'card' } } },
  ])
    expect(replayable({ ...job, ...changed }, user, outlet)).toBe(false);
});
it('allows owner order entry and replay only at an authorized hotel', () => {
  const owner = { ...user, roles: [role('group_admin', null), role('manager')] };
  expect(scope(owner, outlet).basic('/assisted-orders')).toBe(true);
  expect(replayable(job, owner, outlet)).toBe(true);
  const foreign = { ...outlet, propertyId: 'other' };
  expect(scope(owner, foreign).basic('/assisted-orders')).toBe(false);
  expect(replayable(job, owner, foreign)).toBe(false);
  expect(replayable(job, { ...user, roles: [role('group_admin')] }, outlet)).toBe(false);
});
it('blocks management order entry and replay across outlets even with an explicit grant', () => {
  const grants = [{ propertyId: 'hotel', outletId: outlet.id, tasks: ['orders.take' as const] }];
  for (const staff of [
    { ...user, grants, supervisor: true },
    ...['manager', 'accountant', 'director', 'supervisor', 'property_admin'].map((name) => ({
      ...user,
      grants,
      roles: [...user.roles, role(name, 'elsewhere')],
    })),
  ]) {
    expect(scope(staff, outlet).basic('/assisted-orders')).toBe(false);
    expect(scope(staff, outlet).pages.some((p) => p.to === '/assisted-orders')).toBe(false);
    expect(replayable(job, staff, outlet)).toBe(false);
  }
  const other = { ...role('manager', null), propertyId: 'other' };
  expect(replayable(job, { ...user, roles: [...user.roles, other] }, outlet)).toBe(true);
});
it('ignores initial backlog and duplicate alerts', () => {
  expect(freshIds(undefined, [{ id }])).toHaveLength(0);
  expect(freshIds(new Set([id]), [{ id }, { id: 'new' }])).toEqual([{ id: 'new' }]);
});

it('keeps preferred station and dock within the selected outlet', () => {
  const nav = navigation(scope(user, outlet), '/assisted-orders/cashier');
  expect(nav.initial).toEqual('/assisted-orders');
  expect(nav.tabs.map((p) => p.short)).toEqual(['Home', 'Order', 'Tables', 'Delivery']);
  expect(navigation(scope(user, outlet), '/runner').initial).toBe('/runner');
  expect(navigation(scope(user, { ...outlet, id: 'third' })).tabs).toHaveLength(0);
});

it('uses the hotel for Front Desk without a sales outlet or saved till', async () => {
  const { frontDeskHome, navigation } = await import('./policy');
  const desk = { ...user, roles: [role('front_desk', null), role('cashier')] };
  expect(frontDeskHome(desk)).toBe('hotel');
  expect(() => frontDeskHome(desk, true)).toThrow();
  expect(() => frontDeskHome({ ...user, roles: [role('front_desk')] })).toThrow();
  const duties = scope(desk, outlet);
  expect(navigation(duties, '/assisted-orders/cashier').initial).toBe('/reception');
  expect(duties.pages.some((p) => p.to.startsWith('/assisted-orders'))).toBe(false);
  expect(frontDeskHome(user)).toBeUndefined();
});
