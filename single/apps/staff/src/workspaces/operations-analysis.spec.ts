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
