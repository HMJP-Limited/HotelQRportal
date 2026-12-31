import { expect, it } from 'vitest';
import { Bell } from 'lucide-react';
import { paymentBand } from './desk-ledger.js';
import { groupPages, menuOrder, workspaceLabel } from './navigation.js';

it('groups only the pages supplied for the role', () => {
  const groups = groupPages(
    [
      ['home', 'Stores dashboard', Bell],
      ['notifications', 'Inbox', Bell],
    ],
    false,
  );
  expect([...groups.keys()]).toEqual(['Workspace', 'My account']);
  expect(groups.get('My account')?.map(([id]) => id)).toEqual(['notifications']);
});
it('puts the director overview first in the God View group', () => {
  const groups = groupPages(
    [
      ['home', 'God View', Bell],
      ['god-week', 'Current week', Bell],
      ['comparison', 'Outlet comparison', Bell],
    ],
    true,
    true,
  );
  expect([...groups.keys()]).toEqual(['God View', 'Reports & analytics']);
  expect(groups.get('God View')?.map(([id]) => id)).toEqual(['home', 'god-week']);
});
const row = {
  number: 'QA1',
  at: '2026-12-24T07:00:00Z',
  amount: 1200000,
  due: 0,
  status: 'placed',
  method: 'manual_pos',
  vat: 0,
  credit: 0,
};
it('separates collection from service and preserves the order status', () => {
  expect(paymentBand(row)).toBe('Paid · placed');
  expect(paymentBand({ ...row, due: 1 })).toBe('Balance due');
  expect(paymentBand({ ...row, due: row.amount })).toBe('Balance due');
  expect(paymentBand({ ...row, status: 'completed' })).toBe('Paid');
  expect(paymentBand({ ...row, method: 'owner_internal' })).toBe('Executive order');
  expect(paymentBand({ ...row, status: 'voided' })).toBe('voided');
  expect(paymentBand({ ...row, due: undefined })).not.toBe('Paid · placed');
  expect(row.status).toBe('placed');
});

it('keeps dashboard labels scoped to this hotel, workspace and role', () => {
  const roles = [
    { propertyId: 'a', role: 'manager' },
    { propertyId: 'b', role: 'accountant' },
  ];
  expect(workspaceLabel(roles, 'a', true)).toBe('Hotel Manager');
  expect(workspaceLabel(roles, 'a', false)).toBe('Storekeeping');
  expect(workspaceLabel(roles, 'b', true)).toBe('Accounting');
  expect(workspaceLabel(roles, 'b', true, true)).toBe('Director oversight');
  expect(workspaceLabel([...roles, { propertyId: 'a', role: 'accountant' }], 'a', true)).toBe(
    'Accounting',
  );
});

import { sharedPortal } from './navigation.js';
import { staffAssignment, canOpenStaffPage, STAFF_PORTAL_PAGES } from '@hotelqr/contracts';
it.each(['supervisor', 'accountant', 'stock_keeper', 'hotel_manager'])(
  'frames %s without borrowing another property’s role',
  (role) => {
    const roles = [
      { role, propertyId: 'a' },
      { role: 'cashier', propertyId: 'b' },
    ];
    expect(sharedPortal(roles, 'a')?.role).toBe(role);
    expect(sharedPortal(roles, 'b')).toBeUndefined();
    expect(sharedPortal([...roles, { role: 'cashier', propertyId: 'a' }], 'a')).toBeUndefined();
  },
);
it('normalises legacy assignments while preserving scope and hotel manager page checks', () => {
  for (const outletId of [null, 'bar']) {
    const original = { propertyId: 'a', outletId, role: 'manager' };
    const mapped = staffAssignment(original);
    expect(mapped).toEqual({ ...original, role: 'hotel_manager' });
    const pages = (role: string) =>
      STAFF_PORTAL_PAGES.filter((p) => canOpenStaffPage({ roles: [{ ...original, role }] }, p)).map(
        (p) => p.to,
      );
    expect(pages(mapped.role)).toEqual(pages('hotel_manager'));
    expect(pages(mapped.role)).not.toContain('/accounts');
  }
  expect(staffAssignment({ role: 'supervisor' }).role).toBe('supervisor');
});

it('orders authorised director groups consistently with or without executive access', () => {
  const groups = [
    'My account',
    'Reports & analytics',
    'Shifts & team',
    'Sales & collections',
    'God View',
    'My shift',
  ];
  expect(menuOrder([...groups, 'Executive Orders'])).toEqual([
    'God View',
    'Sales & collections',
    'Executive Orders',
    'Shifts & team',
    'My shift',
    'Reports & analytics',
    'My account',
  ]);
  expect(menuOrder(groups)).not.toContain('Executive Orders');
});
it('prioritises local work without introducing extra grants or repeating groups', () => {
  for (const [role, first] of [
    ['Director oversight', 'God View'],
    ['Storekeeping', 'Stock operations'],
    ['Hotel Manager', 'Operations'],
    ['Shift Supervisor', 'Shifts & team'],
    ['Accounting', 'Sales & collections'],
  ] as const) {
    const names = ['My account', 'Executive Orders', first, 'Support & AI', first];
    expect(menuOrder(names, role)).toEqual([
      first,
      'Executive Orders',
      'Support & AI',
      'My account',
    ]);
  }
});
