import { expect, it } from 'vitest';
import { basketQuote, serviceQuote, csvRows } from './pilot29';
import { translate } from './i18n';
const pricing = { serviceChargeRate: 0, vatRate: 0.075 };
const roomPricing = {
  ...pricing,
  serviceChargeRate: 0.1,
  unitRate: { type: 'tray' as const, scope: 'food' as const, value: 50000, categoryIds: [] },
};
const menu = {
  canWaive: true,
  pricing,
  roomPricing,
  items: [
    { id: '1', menuSection: 'food', category: { id: 'hot' } },
    { id: '2', menuSection: 'drinks' },
  ],
};
const line = (id: string) => ({
  entry: { outletMenuItemId: id, quantity: 1, unitPriceMinor: 1075000 },
});
it('uses the destination and food eligibility without charging per dish', () => {
  const quote = (id: string, dest = 'room/r', count = '1') =>
    basketQuote(menu, dest, [line(id)], count, null, true);
  expect(quote('1').totals).toMatchObject({
    serviceCharge: '50000',
    total: '1125000',
    ofWhichVat: '75000',
  });
  expect(quote('1', 'room/r', '2').totals?.total).toBe('1175000');
  expect(quote('2').totals?.total).toBe('1075000');
  expect(quote('2').input).toEqual({});
  expect(quote('1', 'table/t').totals?.serviceCharge).toBe('0');
  expect(quote('unknown').valid).toBe(false);
  expect(
    basketQuote(menu, 'room/r', [line('1'), line('1')], '1', null, false).totals?.serviceCharge,
  ).toBe('50000');
});
it('limits counts, category scope and waiver authority', () => {
  const base = {
    ...roomPricing,
    unitRate: {
      ...roomPricing.unitRate,
      type: 'person' as const,
      scope: 'categories' as const,
      categoryIds: ['hot'],
    },
  };
  const q = (count: string, reason: string | null, permitted = true) =>
    serviceQuote(base, [{ categoryId: 'hot' }], count, reason, permitted);
  for (const n of ['0', '-1', '100', '1.5', '']) expect(q(n, null).valid).toBe(false);
  expect(q('99', null).policy?.fixedChargeMinor).toBe(4950000);
  expect(q('2', ' ').valid).toBe(false);
  expect(q('2', 'Approved').policy?.fixedChargeMinor).toBe(0);
  expect(q('2', 'Approved', false).input).toEqual({ serviceUnits: 2 });
  expect(serviceQuote(base, [{ categoryId: 'cold' }], '1', null, false).input).toEqual({});
});
it('escapes spreadsheet instructions and retains optional fields', () => {
  expect(csvRows([{ name: '=1+1' }, { name: '"a"', waiver: '@x' }])).toContain(
    '"\'=1+1",""\r\n"""a""","\'@x"',
  );
});
it('provides operator controls in all supported locales', () => {
  for (const locale of ['pcm', 'ar', 'fr'] as const)
    for (const label of [
      'Trays',
      'People',
      'Edit unpaid order',
      'Save changes',
      'Export page · CSV',
      'Amendment tickets',
      'Order amended',
    ])
      expect(translate(label, locale)).not.toBe(label);
});
