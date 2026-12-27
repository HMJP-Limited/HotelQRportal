import { it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { localPdf, savedOrder } from './templates';
import { settings } from '../print-fixtures';
import { record31 } from './pilot31';
import { ticketLines, provisionalSlip } from './pilot32';
import { STAFF_PORTAL_PAGES } from '../../../packages/contracts/src/staff-permissions';
import { scope } from './policy';
import {
  staffTaskKeys,
  propertyTask,
  STAFF_TASKS,
} from '../../../packages/contracts/src/staff-tasks';
import { csvRows, importCodes, labelSheet } from './barcode33';
const site = { hotel: 'Dew', operator: 'Amaka', terminal: 'Counter 5', zone: 'Africa/Lagos' };
const outlet = {
  id: 'out',
  propertyId: 'hotel',
  isAcceptingOrders: true,
  nameI18n: { en: 'Pool' },
};
it.each(['cash_on_delivery', 'manual_pos', 'manual_transfer'])(
  'links only matching provisional %s collections to guest checks',
  async (method) => {
    const cash = method === 'cash_on_delivery';
    const job = {
      id: 'local-id',
      currency: 'NGN',
      label: 'Room 1',
      created: 20000,
      body: { expectedTotalMinor: 110000, payment: { method } },
      totals: { ofWhichVat: 7500, serviceCharge: 10000 },
      lines: [{ route: 'kitchen', name: 'Rice', entry: { unitPriceMinor: 100000, quantity: 1 } }],
    };
    const entry = record31(
      [],
      { order: null, request: job.id, method, localMethod: method, amount: 110000, revision: 1 },
      cash ? '1500' : 'PAYMENT-9876',
      20000,
      'e1',
    );
    const print = (e = entry) => ticketLines(job, 'receipt', 'Pool', true, site, e);
    const lines = print();
    expect(lines).toEqual(
      expect.arrayContaining([
        'Dew',
        'Operator Amaka',
        'Station Counter 5',
        'OFFLINE COPY',
        'TOTAL NGN 1100.00',
        ...(cash
          ? ['Tendered NGN 1500.00', 'Change NGN 400.00']
          : ['Reference ending 9876', 'Not proof of payment']),
      ]),
    );
    expect(lines.join(' ')).not.toMatch(/UNPAID|PAYMENT-9876/);
    expect(ticketLines(job, 'kitchen', 'Pool', false, site, entry).join(' ')).not.toMatch(
      /9876|NGN|Tendered|Change/,
    );
    for (const patch of [
      { request: 'x' },
      { amount: 1 },
      { method: 'other' },
      cash ? { tendered: 1 } : { reference: null },
    ])
      expect(() => print({ ...entry, ...patch })).toThrow();
    expect(
      provisionalSlip({ ...entry, request: null, order: 'bill' }, '42', site, 'Pool', false).join(
        ' ',
      ),
    ).toContain(cash ? 'CASH RECEIVED' : 'UNVERIFIED');
    for (const width of [58, 76, 80]) {
      const doc = await PDFDocument.load(
        await localPdf(
          { ...settings((width + 'mm') as '58mm' | '76mm' | '80mm'), outletId: outlet.id },
          outlet,
          'Staff',
          savedOrder(job, 'receipt', true, 'Counter', entry),
        ),
      );
      expect(doc.getPage(0).getWidth()).toBeCloseTo((width * 72) / 25.4);
    }
  },
);
it.each(staffTaskKeys)(
  'scopes %s to its assignment and rejects missing or unrelated roles',
  (k) => {
    const role = {
      propertyId: 'hotel',
      role: 'runner' as const,
      outletId: propertyTask(k) ? null : 'out',
    };
    const user = { id: 'u', email: '', name: '', roles: [role], grants: [{ ...role, tasks: [k] }] };
    const access = scope(user, outlet);
    expect(access.task(k)).toBe(true);
    if (STAFF_PORTAL_PAGES.some((p) => p.to === STAFF_TASKS[k][0]))
      expect(access.pages.map((p) => p.to)).toContain(STAFF_TASKS[k][0]);
    else expect(access.tasks).toEqual([k]);
    expect(access.has('cashier', 'manager', 'group_admin')).toBe(false);
    expect(scope(user, { ...outlet, propertyId: 'other' }).task(k)).toBe(false);
    expect(scope(user, { ...outlet, id: 'another' }).task(k)).toBe(propertyTask(k));
    expect(scope({ ...user, roles: [] }, outlet).task(k)).toBe(false);
    if (propertyTask(k))
      expect(
        scope(
          {
            ...user,
            roles: [{ ...role, outletId: 'out' }],
            grants: [{ ...role, outletId: 'out', tasks: [k] }],
          },
          outlet,
        ).task(k),
      ).toBe(false);
  },
);
it('validates import quantities and codes, forbids duplicates and escapes printed labels', () => {
  const products = [{ sku: 'S1', id: 'a' }];
  const rows = csvRows('SKU,Barcode,Label,Units\r\nS1,ABC-123,"Tea, box",12');
  expect(importCodes(rows, products, [])).toMatchObject([
    { label: 'Tea, box', units: 12, item: 'a' },
  ]);
  expect(() => importCodes(rows, products, ['abc-123'])).toThrow();
  expect(() => importCodes([...rows, rows[1]!], products, [])).toThrow();
  expect(() => importCodes(rows, [], [])).toThrow();
  const sheet = labelSheet('ABC-123', 'Tea <b>', 'Box', 80, 40, 2);
  expect(sheet.match(/<article>/g)).toHaveLength(2);
  expect(sheet).toContain('<rect');
  expect(sheet).not.toContain('<b>');
  expect(() => labelSheet('ABC-123', 'Tea', 'Box', 12, 40, 1)).toThrow();
});
