import { it, expect, vi } from 'vitest';
import { dayLines, archiveLines, variants } from './src/finance34';
import { addStock, validPeriod } from './src/stock34';
import { localPdf, archive as archivedCollection } from './src/templates';
import { settings, outlet } from './print-fixtures';
import { PDFDocument } from 'pdf-lib';
import { validGrants, revokeOperator, unchangedGrant } from './src/grant34';
let data = '';
vi.mock('expo-secure-store', () => ({
  getItem: () => data,
  setItem: (_: string, v: string) => {
    data = v;
  },
}));
const at = Date.parse('2026-12-21T23:20:00Z'),
  date = '2026-12-22';
const cash = {
  id: 'c',
  order: null,
  request: 'new1',
  revision: 1,
  amount: 10000,
  at,
  tendered: 11000,
  reference: null,
  method: 'cash_on_delivery',
};
const card = {
  ...cash,
  id: 'p',
  request: 'new2',
  method: 'manual_pos',
  reference: 'COMPLETE1234',
  tendered: null,
};
const archive = {
  date,
  entries: [cash, card],
  expected: 10000,
  result: { posted: [{ id: 'c', number: 'pool1' }], rejected: [{ id: 'p' }] },
};
it.each(variants)('separates posted, rejected and unverified amounts for %s', (variant) => {
  const rows = dayLines(
    date,
    'Africa/Lagos',
    [archive, { date, entries: [{ ...card, id: 'u', request: '3' }], expected: 0 }],
    ['new1', 'new2'].map((id) => ({
      id,
      at,
      state: 'Synced',
      amount: 10000,
      currency: 'NGN',
      vat: 100,
      service: 500,
    })),
    variant,
  );
  expect(rows).toContain('Net collections NGN 100.00');
  expect(rows).toContain('Pending verification NGN 100.00');
  expect(rows).toContain('Rejected NGN 100.00');
  expect(rows).toContain('Service charge NGN 10.00');
  expect(rows).toContain('VAT included NGN 2.00');
  expect(rows.join(' ')).not.toContain('COMPLETE');
  if (variant === 'Pending payments') expect(rows.join(' ')).not.toContain('pool1');
  if (variant === 'Summary only') expect(rows).not.toContain('Collections');
});
it.each([58, 76, 80])(
  'renders archived receipts on %i mm without exposing full references',
  async (width) => {
    const lines = archiveLines(archive, 'p', 'Pool', 'prev');
    expect(lines.join(' ')).toContain('COPY');
    expect(lines.join(' ')).toContain('Rejected');
    expect(lines.join(' ')).not.toContain('COMPLETE');
    expect(lines.join(' ')).toContain('1234');
    const doc = await PDFDocument.load(
      await localPdf(
        settings((width + 'mm') as '58mm' | '76mm' | '80mm'),
        outlet,
        'Staff',
        archivedCollection(archive, 'p', 'prev'),
      ),
    );
    expect(doc.getPage(0).getWidth()).toBeCloseTo((width * 72) / 25.4);
  },
);
it('filters expired grants and does not revoke other operators', () => {
  const g = (id: string) => ({
    id,
    user: { id },
    o: { id: 'a' },
    profile: { cash: true, outletId: 'a' },
    at: Date.now(),
    last: Date.now(),
    failures: 0,
  });
  const one = g('one'),
    two = g('two');
  data = JSON.stringify([
    one,
    two,
    { ...g('old'), failures: 5 },
    { ...g('wrong'), o: { id: 'b' } },
  ]);
  expect(validGrants()).toEqual([one, two]);
  revokeOperator('one');
  expect(unchangedGrant('one', JSON.stringify(one))).toBe(false);
  expect(validGrants()).toEqual([two]);
});
it('groups tracked products and checks dates and order limits', () => {
  expect(addStock({ a: 1 }, 'a', '2')).toEqual({ a: 3 });
  expect(addStock({ a: 1000000 }, 'a', '1')).toBeNull();
  expect(addStock({}, 'a', '2.5')).toBeNull();
  expect(validPeriod('2026-02-30', date)).toBe(false);
  expect(validPeriod(date, date)).toBe(true);
});

import { permittedDesk, teamChange } from './src/teams34';
import { scope } from './src/policy';
import { STAFF_ACCESS_GROUPS } from '../../packages/contracts/src/staff-permissions';
import { deskNames } from '../../packages/contracts/src/team-desks';
it.each(STAFF_ACCESS_GROUPS.map((g) => g.role))(
  'restricts team desk access by assignment, station and duties for %s',
  (role) => {
    const o = { propertyId: 'p', id: 'pool', nameI18n: { en: 'Pool' }, isAcceptingOrders: true };
    const user = {
      id: 'operator',
      name: 'Staff',
      email: '',
      roles: [{ propertyId: 'p', role, outletId: role === 'group_admin' ? null : o.id }],
    };
    const here = scope(user, o);
    for (const desk of deskNames) {
      expect(permittedDesk(desk, here, 'p', true)).toBe(false);
      expect(permittedDesk(desk, here, 'other', false)).toBe(false);
      if (role !== 'group_admin')
        expect(permittedDesk(desk, scope(user, { ...o, id: 'bar' }), 'p', false)).toBe(false);
    }
    expect(permittedDesk('service-dispatch', here, 'p', false)).toBe(
      [
        'group_admin',
        'property_admin',
        'manager',
        'front_desk',
        'waiter',
        'runner',
        'cashier',
      ].includes(role),
    );
    expect(permittedDesk('approvals', here, 'p', false)).toBe(
      ['group_admin', 'property_admin', 'manager'].includes(role),
    );
  },
);
it('preserves handover revision and refuses unsupported actions and wrong outlet', () => {
  const row = {
    id: 'd',
    title: 'Towels',
    detail: 'Floor 2',
    at: '',
    outletId: 'pool',
    status: 'open',
    kind: 'handover',
    revision: 5,
    commands: ['resolve'],
  };
  expect(teamChange(row, 'resolve', 'pool', { note: 'Done' })).toMatchObject({
    revision: 5,
    note: 'Done',
  });
  expect(() => teamChange(row, 'assign', 'pool', {})).toThrow();
  expect(() => teamChange(row, 'resolve', 'bar', {})).toThrow();
});
