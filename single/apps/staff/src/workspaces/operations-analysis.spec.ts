import { expect, it } from 'vitest';
import type { CloseItem, CloseReview } from '@hotelqr/contracts';
import { analysis } from './operations-analysis.js';
it('keeps receipt totals out of collections and credits portions independently of cash payouts', () => {
  const line = (category: string, value: number, staff = 'A', outlet = 'Bar'): CloseItem => ({
    category,
    id: category,
    version: '1',
    at: '2026-12-01',
    reference: '1',
    staff,
    person: staff,
    outlet,
    status: 'ok',
    info: 'POS',
    value,
    due: 0,
  });
  const sample = [
    { ...line('Orders', 250000), vat: 17442 },
    line('Credited sales', 100000),
    line('Credited sales', 150000, 'B', 'Kitchen'),
    line('Collections', 200000),
    line('Combined receipts', 200000),
    line('Cash movements', 60000),
    line('Cash movements', -10000),
  ];
  const report = analysis(
    sample,
    String,
    { from: '2026-12-01', through: '2026-12-02', hotel: { today: '2026-12-02' } } as CloseReview,
    true,
  );
  expect(report.vat).toBe(17442);
  expect(report.trend.map((x) => [x.value, x.collected])).toEqual([
    [250000, 250000],
    [0, 0],
  ]);
  expect(report.sections[2].rows).toEqual([
    ['B', 1, '150000', '0', '0'],
    ['A', 1, '100000', '250000', '0'],
  ]);
});

import { bridge, billFilter } from './reconciliation.js';
it('separates placement, payment, service and recognition dates and carries corrected VAT once', () => {
  const order = {
    category: 'Orders',
    status: 'placed',
    pending: true,
    value: 250000,
    original: 1850000,
    originalVat: 129070,
    vat: 17442,
    due: 0,
    ledger: 0,
    ledgerVat: 0,
  } as CloseItem;
  const data = [
    order,
    { ...order, status: 'cancelled' },
    { ...order, status: 'completed', pending: false, value: 40000, vat: 2791 },
    { ...order, category: 'Sales journal', value: 60000, vat: 4186, status: 'Outside placements' },
  ];
  expect(billFilter(order, 'Adjusted bills')).toBe(true);
  expect(billFilter(order, 'Journal differences')).toBe(true);
  const r = bridge(data, String).rows;
  expect(r[1]).toEqual(['After adjustments', 2, '290000', '20233']);
  expect(r[3]).toEqual(['Covered, awaiting service', 1, '250000', '17442']);
  expect(r.at(-1)).toEqual(['Adjusted less journal', '', '230000', '16047']);
});
