/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { staffTaskKeys, STAFF_TASKS, STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
import {
  ownerAt,
  showPosShiftPrompt,
  canSee,
  groupActions,
  accessPages,
  handoffs,
  task,
} from './portal-policy.js';
import type { StaffIdentity } from './auth.js';
const runner: StaffIdentity = {
  id: '1',
  name: 'Runner',
  email: 'test@example.test',
  roles: [{ propertyId: 'A', role: 'runner', outletId: 'bar' }],
  grants: [{ propertyId: 'A', outletId: 'bar', tasks: ['kitchen.items'] }],
};
describe('page permission coverage', () => {
  it('keeps guide access in the selected hotel', () => {
    for (const role of ['director', 'waiter', 'accountant', 'supervisor', 'hotel_manager']) {
      const user = { roles: [{ role, propertyId: 'A' }] };
      expect(canSee(user, '/guides', 'A')).toBe(true);
      expect(canSee(user, '/guides', 'B')).toBe(false);
    }
  });
  it('shows the staff directory only for eligible roles or a scoped directory task', () => {
    for (const role of ['accountant', 'manager', 'director', 'group_admin', 'property_admin']) {
      const user = { roles: [{ propertyId: 'A', role, outletId: 'bar' }] };
      expect(canSee(user, '/team', 'A', 'bar')).toBe(true);
      expect(canSee(user, '/team', 'A', 'rooms')).toBe(false);
    }
    const granted = {
      ...runner,
      grants: [{ propertyId: 'A', outletId: 'bar', tasks: ['team.read' as const] }],
    };
    expect(canSee(granted, '/team', 'A', 'bar')).toBe(true);
    expect(canSee(granted, '/team', 'A', 'rooms')).toBe(false);
    expect(canSee(granted, '/team', 'B')).toBe(false);
    expect(canSee(runner, '/team', 'A')).toBe(false);
  });
  it('limits shift oversight to leads and explicit grants in the selected hotel and outlet', () => {
    const path = '/staff-shifts';
    for (const role of [
      'supervisor',
      'hotel_manager',
      'manager',
      'property_admin',
      'group_admin',
    ] as const) {
      const lead = { roles: [{ role, propertyId: 'A' }] };
      expect(canSee(lead, path, 'A')).toBe(true);
      expect(canSee(lead, path, 'B')).toBe(false);
      expect(groupActions(path, role).includes('Extend shifts and decide requests')).toBe(
        role !== 'supervisor',
      );
    }
    expect(canSee(runner, path, 'A')).toBe(false);
    const granted = {
      ...runner,
      grants: [{ propertyId: 'A', outletId: 'bar', tasks: ['shifts.review' as const] }],
    };
    expect(canSee(granted, path, 'A', 'bar')).toBe(true);
    expect(canSee(granted, path, 'A', 'rooms')).toBe(false);
  });
  it('keeps operational dashboards scoped and away from Director-only logins', () => {
    const user = { roles: [{ role: 'accountant', propertyId: 'A', outletId: 'bar' }] };
    expect(canSee(user, '/accounts', 'A', 'bar')).toBe(true);
    expect(canSee(user, '/accounts', 'A', 'restaurant')).toBe(false);
    expect(canSee(user, '/stores', 'A')).toBe(false);
    for (const path of ['/accounts', '/stores']) {
      expect(canSee({ roles: [{ role: 'director', propertyId: 'A' }] }, path, 'A')).toBe(false);
      expect(canSee(runner, path, 'A')).toBe(false);
    }
    expect(
      canSee({ ...runner, grants: [{ propertyId: 'A', tasks: ['stock.manage'] }] }, '/stores', 'A'),
    ).toBe(true);
    expect(
      canSee(
        { ...runner, grants: [{ propertyId: 'A', tasks: ['finance.expenses'] }] },
        '/accounts',
        'A',
      ),
    ).toBe(false);
  });
  it('accounts for every staff route, excluding redirects and sign-in', () => {
    const routes = Object.keys(import.meta.glob('../routes/*.tsx'))
      .map((f) => f.split('/').pop()!.slice(0, -4))
      .filter(
        (name) =>
          !['__root', 'login', 'sso.callback', 'setup', 'activate', 'catalog'].includes(name),
      )
      .map((name) => (name === 'index' ? '/' : '/' + name.replaceAll('.', '/')));
    expect(Object.keys(accessPages).sort()).toEqual(routes.sort());
  });
  it('limits hotel control defaults to hotel-wide roles and keeps page grants separate', () => {
    const path = '/management/hotel-controls';
    for (const role of ['group_admin', 'property_admin', 'accountant', 'front_desk'] as const) {
      expect(canSee({ roles: [{ role, propertyId: 'A' }] }, path, 'A')).toBe(true);
      expect(canSee({ roles: [{ role, propertyId: 'A', outletId: 'bar' }] }, path, 'A')).toBe(
        false,
      );
      expect(canSee({ roles: [{ role, propertyId: 'A' }] }, path, 'B')).toBe(false);
    }
    expect(canSee(runner, path, 'A')).toBe(false);
    expect(groupActions(path, 'runner')).toEqual([]);
  });
  it.each(staffTaskKeys)(
    '%s respects staff and QR Admin page boundaries and cannot grant cashier or hotel administration',
    (k) => {
      const user = {
        ...runner,
        roles: [{ role: 'runner', propertyId: 'A' }],
        grants: [{ propertyId: 'A', tasks: [k] }],
      };
      const page = STAFF_TASKS[k][0];
      if (page.startsWith('/settings/booking-room-management/')) {
        expect(canSee(user, page, 'A')).toBe(true);
        expect(canSee(user, '/reception', 'A')).toBe(false);
      } else {
        expect(accessPages[page]).toBeTruthy();
        expect(canSee(user, page, 'A')).toBe(
          !(k.startsWith('night.') || k.startsWith('pilot.') || k.startsWith('report.')) &&
            !(k.startsWith('correction.') || k.startsWith('roomstock.')) &&
            (!k.startsWith('reception.') || k === 'reception.view'),
        );
      }
      if (k.startsWith('correction.') || k.startsWith('roomstock.'))
        expect(
          canSee({ ...user, roles: [{ role: 'stock_keeper', propertyId: 'A' }] }, page, 'A'),
        ).toBe(true);
      expect(canSee(user, page, 'B')).toBe(false);
      expect(canSee(user, '/assisted-orders/cashier', 'A')).toBe(false);
      expect(ownerAt(user, 'A')).toBe(false);
    },
  );
  it('limits greeting grants to matching scope', () => {
    const bar = {
      ...runner,
      grants: [{ propertyId: 'A', outletId: 'bar', tasks: ['greetings.cards' as const] }],
    };
    expect(canSee(bar, '/greetings', 'A', 'bar')).toBe(true);
    expect(canSee(bar, '/greetings', 'A', 'rooms')).toBe(false);
    expect(
      canSee(
        { ...runner, grants: [{ propertyId: 'A', tasks: ['greetings.staff'] }] },
        '/greetings',
        'A',
      ),
    ).toBe(false);
  });
  it('keeps limited tasks and access inspection scoped to the right location', () => {
    expect(task(runner, 'A', 'bar', 'kitchen.items')).toBe(true);
    expect(task(runner, 'A', 'bar', 'kitchen.advance')).toBe(false);
    expect(canSee(runner, '/kds', 'A', 'rooms')).toBe(false);
    expect(ownerAt({ ...runner, roles: [{ propertyId: 'B', role: 'group_admin' }] }, 'A')).toBe(
      false,
    );
    expect(
      ownerAt(
        { ...runner, roles: [{ propertyId: 'A', outletId: 'bar', role: 'group_admin' }] },
        'A',
      ),
    ).toBe(false);
  });
  it('describes each group and distinguishes administrative handoffs', () => {
    for (const path of Object.keys(accessPages)) {
      const actions = STAFF_ACCESS_GROUPS.flatMap((g) =>
        groupActions(path, g.role, {
          role: g.role,
          members: 1,
          propertyWide: 1,
          exceptions: 0,
          rights: { view: true },
        }),
      );
      expect(actions.length, path).toBeGreaterThan(0);
      if (handoffs[path]) expect(actions).toHaveLength(1);
    }
  });
});

it('separates stock and accounting access for roles and scoped tasks', () => {
  const keeper = { roles: [{ role: 'stock_keeper', propertyId: 'A', outletId: 'bar' }] };
  const delegated: StaffIdentity = {
    ...runner,
    grants: [{ propertyId: 'A', outletId: 'bar', tasks: ['stock.view'] }],
  };
  for (const staff of [keeper, delegated]) {
    expect(canSee(staff, '/stores', 'A', 'bar')).toBe(true);
    expect(canSee(staff, '/stores', 'B')).toBe(false);
    expect(canSee(staff, '/stores', 'A', 'pool')).toBe(false);
    expect(canSee(staff, '/accounts', 'A', 'bar')).toBe(false);
  }
  expect(canSee(runner, '/stores', 'A', 'bar')).toBe(false);
});
it('gives migrated supervisors their duty board without old operational authority', () => {
  const who = { roles: [{ propertyId: 'A', role: 'supervisor' }] };
  for (const path of ['/staff-shifts', '/greetings']) expect(canSee(who, path, 'A')).toBe(true);
  for (const path of [
    '/manager',
    '/finance',
    '/accounts',
    '/kds',
    '/runner',
    '/team',
    '/management/dishes',
    '/assisted-orders/cashier',
  ])
    expect(canSee(who, path, 'A'), path).toBe(false);
});
it('General Manager has scoped oversight without checkout or administration', async () => {
  const { hotelManagerTasks } = await import('@hotelqr/contracts');
  const user = {
    roles: [{ role: 'hotel_manager', propertyId: 'A' }],
    grants: [{ propertyId: 'A', tasks: [...hotelManagerTasks] }],
  };
  for (const path of [
    '/team',
    '/staff-shifts',
    '/manager',
    '/finance',
    '/reports',
    '/transactions',
    '/god-view',
    '/stores',
    '/service-dispatch',
    '/kds',
    '/runner',
    '/all-orders',
    '/shift-handover',
    '/approvals',
    '/outlet-comparison',
  ]) {
    expect(canSee(user, path, 'A'), path).toBe(true);
    expect(canSee(user, path, 'B'), path).toBe(false);
  }
  for (const path of [
    '/credentials',
    '/management/hotel-controls',
    '/assisted-orders',
    '/tax-compliance',
    '/assisted-orders/cashier',
    '/sales-archive',
  ])
    expect(canSee(user, path, 'A'), path).toBe(false);
});

describe('POS service outlet shift prompt', () => {
  const desk = { propertyId: 'A', role: 'front_desk' };
  const cashier = { propertyId: 'A', role: 'cashier', outletId: 'bar' };
  it('leaves Reception usable on login, including accounts with stale assignments', () => {
    expect(showPosShiftPrompt({ roles: [desk] })).toBe(false);
    expect(showPosShiftPrompt({ roles: [cashier, desk] })).toBe(false);
    expect(showPosShiftPrompt({ roles: [{ ...desk, outletId: 'rooms' }] })).toBe(false);
  });
  it('keeps the regular service prompt separate from the cashier gate', () => {
    expect(showPosShiftPrompt(runner)).toBe(true);
    expect(showPosShiftPrompt({ roles: [cashier] })).toBe(false);
  });
});
