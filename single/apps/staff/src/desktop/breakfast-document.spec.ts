import { it, expect, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { receiptPrintWidthMm, RECEIPT_PAPERS, type ReceiptPaper } from '@hotelqr/contracts';
import { breakfastPdf } from './breakfast-document.js';
import type { Board } from './breakfast.js';

const totals = {
  occupied: 1,
  vacant: 1,
  guests: 3,
  served: 2,
  dineIn: 1,
  delivered: 1,
  pending: 0,
  ready: 0,
  waiting: 0,
  requested: 0,
  missed: 1,
  declined: 0,
  billed: 100000,
  due: 100000,
  deliveries: 1,
  units: 1,
};
it.each(Object.keys(RECEIPT_PAPERS) as ReceiptPaper[])(
  'fits daily and multi-page period breakfast reports on %s',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    const base = { paper, propertyName: 'Example Hotel', zone: 'Africa/Lagos' };
    try {
      const daily = await breakfastPdf(
        {
          ...base,
          day: '2024-02-01',
          rights: { reports: true },
          rooms: [
            {
              number: '314',
              people: [
                { guest: 'PRIVATE', mode: 'delivery', status: 'served', meal: 'Omelette' },
                { mode: 'delivery', status: 'served', meal: 'Tea' },
              ],
            },
            { number: '003', people: [{ mode: 'restaurant', status: 'served' }] },
            { number: '105', people: [{ status: 'missed' }] },
            { number: '211', people: [{ mode: 'delivery', status: 'ready' }] },
            { number: '115', people: [] },
            { number: '078', people: null },
          ],
          bills: [],
        } as unknown as Board,
        'Breakfast lead',
      );
      const printed = draw.mock.calls.map(([text]) => text).join(' ');
      expect(printed).toContain('DAILY SUMMARY');
      expect(printed).toContain('CONFIRMED ROOMS 003, 105, 211, 314');
      expect(printed).toContain('ROOM DELIVERED TO 314');
      expect(printed).toContain('UNCONFIRMED ROOMS (NO SHOW)');
      expect(printed).toContain('Unconfirmed: 078 No show: 105');
      expect(printed).not.toMatch(/ROOM REGISTER|PRIVATE|115|DELIVERY CHARGES/);
      const days = Array.from({ length: 29 }, (_, idx) => ({
        ...totals,
        day: '2024-02-' + String(idx + 1).padStart(2, '0'),
      }));
      const monthly = await breakfastPdf(
        {
          ...base,
          title: 'Monthly',
          from: days[0]!.day,
          through: days[28]!.day,
          days,
          totals,
          calendarDays: 29,
          meals: [{ name: 'Long guest meal description '.repeat(4), count: 29 }],
          methods: [{ method: 'manual_transfer', billed: 2900000, due: 100000 }],
        },
        'Breakfast lead',
      );
      const exceptions = await breakfastPdf(
        {
          ...base,
          from: '2024-02-01',
          through: '2024-02-29',
          events: days.map(({ day }) => ({
            day,
            at: day + 'T07:00:00Z',
            room: '314',
            by: 'Shift supervisor',
            action: 'approve',
            previous: 'pending',
            next: 'approved',
            reason: 'Confirmed for additional guest. '.repeat(4),
            positions: [2],
          })),
        },
        'Breakfast lead',
      );
      const stock = RECEIPT_PAPERS[paper],
        mm = 72 / 25.4,
        margin = stock.thermal ? 12 : 32;
      for (const bytes of [daily, monthly, exceptions]) {
        const pdf = await PDFDocument.load(bytes);
        if (bytes !== daily) expect(pdf.getPageCount()).toBeGreaterThan(1);
        for (const page of pdf.getPages()) {
          expect(page.getWidth()).toBeCloseTo(stock.widthMm * mm);
          if (stock.heightMm) expect(page.getHeight()).toBeCloseTo(stock.heightMm * mm);
        }
      }
      for (const [text, args] of draw.mock.calls) {
        expect(args!.x!).toBeGreaterThanOrEqual(margin - 0.01);
        expect(args!.x! + args!.font!.widthOfTextAtSize(text, args!.size!)).toBeLessThanOrEqual(
          receiptPrintWidthMm(paper) * mm - margin + 0.01,
        );
        expect(args!.y!).toBeGreaterThan(0);
      }
    } finally {
      draw.mockRestore();
    }
  },
);

it('hides financial details in daily and period previews without reporting rights', async () => {
  const { reportSections } = await import('./breakfast-summary.js');
  const base = { paper: '80mm', propertyName: 'Test', zone: 'Africa/Lagos' };
  const daily = reportSections(
    {
      ...base,
      day: '2026-12-20',
      rights: { financial: false },
      rooms: [
        {
          number: '105',
          people: [{ guest: 'Guest 1', status: 'served', mode: 'delivery', orderId: 'id' }],
        },
      ],
      bills: [{ id: 'id', number: 'PRIVATE-BILL', total: 100000, due: 100000, quantity: 1 }],
    } as Board,
    'Tester',
  );
  const period = reportSections(
    {
      ...base,
      title: 'Quarterly',
      financial: false,
      calendarDays: 90,
      from: '2026-10-01',
      through: '2026-12-20',
      totals,
      days: [{ day: '2026-12-20', ...totals }],
      meals: [],
      methods: [],
    },
    'Tester',
  );
  for (const groups of [daily, period]) {
    const text = JSON.stringify(groups).toLowerCase();
    expect(text).toContain('served');
    expect(text).not.toMatch(/private-bill|billed|balance due|delivery charges|1,000/);
  }
});

it('separates occupancy from service and counts each delivery room once', async () => {
  const { dailyRooms, reportSections } = await import('./breakfast-summary.js');
  const day = {
    day: '2026-12-23',
    propertyName: 'Hotel',
    zone: 'Africa/Lagos',
    rights: { reports: true, financial: true },
    rooms: [
      {
        number: '102',
        people: [
          { mode: 'delivery', status: 'served' },
          { mode: 'delivery', status: 'served' },
          { status: 'missed' },
        ],
      },
      {
        number: '101',
        people: [{ status: 'missed' }, { decision: 'rejected', status: 'waiting' }],
      },
      { number: '001', people: [{ mode: 'delivery', status: 'requested' }] },
      { number: '201', people: [] },
      { number: '305', people: null },
    ],
    bills: [],
  } as unknown as Board;
  expect(dailyRooms(day)).toEqual({
    confirmed: ['001', '101', '102'],
    delivered: ['102'],
    unconfirmed: ['305'],
    missed: ['101'],
  });
  const empty = reportSections({ ...day, rooms: [] }, 'Staff').slice(-3);
  expect(empty.map((g) => g.lines.map((l) => l.text))).toEqual([
    ['None'],
    ['None'],
    ['Unconfirmed: None', 'No show: None'],
  ]);
  await expect(
    breakfastPdf({ ...day, rights: { ...day.rights, reports: false } }, 'Staff'),
  ).rejects.toThrow(/permission/);
});
