import { expect, it } from 'vitest';
import { conflictDraft, reconciliation, currencyRows, ticketTarget } from './pilot30';
const menu = {
  pricingRevision: 4,
  pricing: {
    serviceChargeRate: 0,
    vatRate: 0.075,
    unitRate: { type: 'tray', value: 50000, scope: 'food', categoryIds: [] },
  },
  items: [{ id: 'A', menuSection: 'food', priceMinor: 200000 }],
};
const body = {
  payment: { method: 'cash_on_delivery' },
  outletId: 'o',
  destination: { kind: 'pickup' },
  items: [{ outletMenuItemId: 'A', quantity: 2, unitPriceMinor: 150000 }],
  requestId: 'keep',
  expectedTotalMinor: 350000,
};
it('requires a fresh server quote and preserves quantities on repricing', () => {
  const quote = conflictDraft(body, menu, '2');
  expect(quote).toMatchObject({
    pricingRevision: 4,
    serviceUnits: 2,
    items: [{ quantity: 2, unitPriceMinor: 200000 }],
  });
  expect(quote).not.toHaveProperty('expectedTotalMinor');
  expect(body.items[0]!.unitPriceMinor).toBe(150000);
  expect(() => conflictDraft(body, menu, '0')).toThrow();
  expect(() => conflictDraft({ ...body, waiverReason: 'offline' }, menu, '2')).toThrow();
  expect(() => conflictDraft({ ...body, payment: { method: 'card' } }, menu, '1')).toThrow();
  expect(() => conflictDraft(body, { ...menu, items: [] }, '2')).toThrow();
});
it('does not count open or posted charges as settled', () => {
  const row = {
    currency: 'NGN',
    chargeMinor: 50000,
    unit: 'tray',
    units: 1,
    settlement: 'open',
    waivedMinor: 0,
  };
  const totals = reconciliation([
    row,
    { ...row, settlement: 'settled' },
    { ...row, settlement: 'posted' },
    { ...row, chargeMinor: 0, waivedMinor: 50000 },
  ]);
  expect(totals[0]![1]).toMatchObject({
    net: 150000,
    settled: 50000,
    open: 50000,
    waived: 50000,
    posted: 50000,
    trays: 3,
  });
  expect(currencyRows([row])[0]).toMatchObject({ charge: '500.00' });
});
it('limits activity links to the two order events', () => {
  const id = 'abcde000-1111-4000-8000-123456789abc';
  expect(ticketTarget('cancelled:' + id)).toBe(id);
  expect(ticketTarget('amended:' + id)).toBe(id);
  expect(ticketTarget('placed:' + id)).toBeUndefined();
  expect(ticketTarget('amended:../orders')).toBeUndefined();
});
it.each(['manual_transfer', 'manual_pos'])(
  'preserves %s when obtaining a fresh quote',
  (method) => {
    expect(conflictDraft({ ...body, payment: { method } }, menu, '2')).toMatchObject({
      payment: { method },
    });
  },
);
