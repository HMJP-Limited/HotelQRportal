import { afterEach, describe, expect, it, vi } from 'vitest';
import { canUnlock, htmlSlip, pinWindow, ticketLines } from './pilot32';
import { record31 } from './pilot31';
import { replayable } from './policy';
import { stockLines, workbook } from './stock32';
import { stockWorkbook } from '../../staff/src/features/stock-workbook';
import { zipSync, strToU8 } from 'fflate';
import { remembered, forget, unlockCredential, saveCredential } from './remember32';
const vault = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  getItem: (k: string) => vault.get(k),
  setItem: (k: string, v: string) => vault.set(k, v),
  setItemAsync: async (k: string, v: string, options: any) => {
    expect(options.requireAuthentication).toBe(true);
    vault.set(k, v);
  },
  getItemAsync: async (k: string, options: any) => {
    expect(options.requireAuthentication).toBe(true);
    return vault.get(k);
  },
  deleteItemAsync: async (k: string) => vault.delete(k),
}));
vi.mock('expo-local-authentication', () => ({
  authenticateAsync: async () => ({ success: false }),
}));
afterEach(() => vault.clear());
describe('private station access', () => {
  it.each(['bio', 'device'] as const)(
    'restores %s then destroys access at logout',
    async (mode) => {
      const secret = 'a'.repeat(64);
      await saveCredential(mode, secret, 'u');
      expect(remembered()).toBe(mode);
      expect(await unlockCredential()).toEqual({ id: 'u', secret });
      forget();
      expect(remembered()).toBe('none');
      await expect(unlockCredential()).rejects.toThrow();
    },
  );
  it('refuses configured lock cancellation', async () => {
    await saveCredential('device', 'b'.repeat(64), 'u');
    vault.set('lock.u', 'yes');
    await expect(unlockCredential()).rejects.toThrow('cancelled');
  });
  it('enforces offline clock, cutoff and failure limit', () => {
    expect(canUnlock(1, 2, 4, 3)).toBe(true);
    for (const [at, last, n, now] of [
      [1, 2, 0, 1],
      [1, 2, 5, 3],
      [1, 2, 0, pinWindow + 1],
      [1, NaN, 0, 2],
    ] as const)
      expect(canUnlock(at, last, n, now)).toBe(false);
  });
});
const outlet = {
  id: 'out',
  propertyId: 'hotel',
  isAcceptingOrders: true,
  nameI18n: { en: 'Pool' },
};
const user = {
  id: 'user',
  email: '',
  name: '',
  roles: [{ propertyId: 'hotel', outletId: 'out', role: 'cashier' as const }],
};
const job = {
  user: 'user',
  id: 'a1234567b',
  currency: 'NGN',
  label: 'Table 4',
  created: 10,
  outlet: 'out',
  body: {
    outletId: 'out',
    payment: { method: 'manual_pos' },
    requestId: 'a1234567b',
    expectedTotalMinor: 33000,
  },
  totals: { ofWhichVat: 100, serviceCharge: 3000 },
  lines: [
    { route: 'bar', name: 'Juice', entry: { unitPriceMinor: 20000, quantity: 1 } },
    {
      route: 'kitchen',
      name: 'Rice',
      entry: { notes: 'Plain', unitPriceMinor: 10000, quantity: 1 },
    },
  ],
};
it('prints routed items, provisional amounts, tax and explicit duplicate markings', () => {
  const guest = ticketLines(job, 'receipt', 'Pool', false);
  expect(guest).toEqual(
    expect.arrayContaining([
      'TOTAL NGN 330.00',
      'VAT included NGN 1.00',
      'Service charge NGN 30.00',
      'GUEST CHECK • UNPAID',
    ]),
  );
  const kitchen = ticketLines(job, 'kitchen', 'Pool', true).join(' ');
  expect(kitchen).toContain('Plain');
  expect(kitchen).toContain('COPY');
  expect(kitchen).not.toMatch(/Juice|NGN/);
  expect(() => ticketLines({ ...job, expired: true }, 'bar', 'Pool', false)).toThrow();
  expect(htmlSlip(['عصير <img>'], 144)).toContain('عصير &lt;img&gt;');
});
it('only queues unpaid local methods from the same staff and outlet', () => {
  for (const method of [
    'manual_pos',
    'manual_transfer',
    'cash_on_delivery',
    'card',
    'room_charge',
    'owner_internal',
  ]) {
    const candidate = { ...job, body: { ...job.body, payment: { method } } };
    expect(replayable(candidate, user, outlet)).toBe(
      ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(method),
    );
    expect(replayable(candidate, user, { ...outlet, id: 'other' })).toBe(false);
  }
  expect(replayable({ ...job, body: { ...job.body, waiverReason: 'gift' } }, user, outlet)).toBe(
    false,
  );
});
it('binds unpaid POS records and forbids changing the original method', () => {
  const bill = {
    amount: 33000,
    method: 'manual_pos',
    localMethod: 'manual_pos',
    request: job.id,
    order: null,
    revision: 1,
  };
  const r = record31([], bill, 'pos-1234', 20, 'entry');
  expect(r).toMatchObject({ reference: 'POS-1234', request: job.id, tendered: null });
  expect(() => record31([r], bill, 'pos-2222', 22, 'next')).toThrow();
  expect(() =>
    record31([], { ...bill, method: 'manual_transfer' }, 'ref-01', 25, 'next'),
  ).toThrow();
});
it('round trips the web workbook and preserves SKU zeros', () => {
  const bytes = stockWorkbook([
    ['SKU', 'Quantity'],
    ['0012', '4'],
  ]);
  expect(workbook(bytes)).toBe('0012,4');
  expect(stockLines('sku,qty\r\nABC,2')).toBe('ABC,2');
  expect(() =>
    workbook(zipSync({ 'xl/worksheets/sheet1.xml': strToU8('<!DOCTYPE unsafe>') })),
  ).toThrow();
});
