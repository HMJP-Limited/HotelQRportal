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
          reportId: 'BF-20240201-ABCDEF98',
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
      expect(printed).toContain('BREAKFAST DAILY SUMMARY');
      expect(printed).toContain('Report ID');
      expect(printed).toContain('I certify that I independently checked the rooms, meals served');
      expect(printed).toContain('Supervisor name Supervisor signature Date and time');
      expect(printed).toContain('BF-20240201-ABCDEF98');
      expect(printed).toContain('CONFIRMED ROOMS 003, 105, 211, 314');
      expect(printed).toContain('ROOMS DELIVERED TO 314');
      expect(printed).toContain('UNCONFIRMED ROOMS (NO SHOW)');
      expect(printed).toContain('UNCONFIRMED ROOMS (NO SHOW) 078, 105');
      expect(printed).not.toMatch(/Unconfirmed:|No show:/);
      expect(printed).not.toMatch(/ROOM REGISTER|PRIVATE|115|DAILY PAYMENTS REPORT/);
      expect(printed).toContain('Example Hotel');
      expect((await PDFDocument.load(daily)).getPageCount()).toBe(2);
      const pageOf = (name: string) =>
        draw.mock.contexts[draw.mock.calls.findIndex(([s]) => s === name)];
      expect(pageOf('BREAKFAST DAILY SUMMARY II')).toBeTruthy();
      expect(pageOf('SUPERVISOR CERTIFICATION')).toBe(pageOf('Supervisor signature'));
      expect(pageOf('Supervisor signature')).toBe(pageOf('BREAKFAST DAILY SUMMARY II'));
      expect(pageOf('CONFIRMED ROOMS')).toBe(pageOf('BREAKFAST DAILY SUMMARY II'));
      expect(pageOf('CONFIRMED ROOMS')).not.toBe(pageOf('BREAKFAST DAILY SUMMARY'));
      draw.mockClear();
      const rooms = Array.from({ length: 96 }, (_, i) => ({
        number: String(i + 1).padStart(3, '0'),
        people: [{ mode: 'delivery', status: 'served', orderId: String(i) }],
      }));
      const bills = rooms.map((room, i) => ({
        id: String(i),
        number: '3E57-20261220-' + String(i + 1).padStart(4, '0'),
        dailyNumber: room.number.padStart(6, '0'),
        status: 'placed',
        total: 100000,
        quantity: 1,
        due: i % 2 ? 0 : 25000,
        collected: {
          pos: i % 2 ? 100000 : 0,
          cash: i % 2 ? 0 : 75000,
          transfer: 0,
          online: 0,
          credits: 0,
          room: 0,
        },
      }));
      const served = await breakfastPdf(
        {
          ...base,
          day: '2026-12-20',
          rooms,
          bills,
          rights: { financial: true, reports: true },
        } as unknown as Board,
        'Staff',
      );
      const content = draw.mock.calls.map(([str]) => str);
      expect(content.filter((s) => s === 'PAID')).toHaveLength(48);
      expect(content.filter((s) => s === 'NOT PAID')).toHaveLength(48);
      expect(content).toEqual(
        expect.arrayContaining([
          'Billed',
          '96,000.00',
          'Balance due',
          '12,000.00',
          'POS',
          '48,000.00',
          'Cash',
          '36,000.00',
          '3E57-20261220-0096',
        ]),
      );
      expect(content.join(' ')).not.toMatch(/Record ID:|Charge units|Deliveries/);
      if (!RECEIPT_PAPERS[paper].thermal) expect(content).toContain(':: 000096');
      expect(content.filter((s) => s === 'ORDER ID').length).toBeGreaterThan(1);
      expect((await PDFDocument.load(served)).getPageCount()).toBeGreaterThan(1);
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
  expect(empty.map((g) => g.lines.map((l) => l.text))).toEqual([['None'], ['None'], ['None']]);
  await expect(
    breakfastPdf({ ...day, rights: { ...day.rights, reports: false } }, 'Staff'),
  ).rejects.toThrow(/permission/);
});

it('groups shared delivery orders once and keeps separate trips and partial payments visible', async () => {
  const { reportSections } = await import('./breakfast-summary.js');
  const day = {
    day: '2026-12-23',
    propertyName: 'Hotel',
    zone: 'Africa/Lagos',
    rights: { reports: true, financial: true },
    rooms: [
      {
        number: '007',
        people: ['a', 'a', 'b', 'c', 'd'].map((orderId) => ({
          status: 'served',
          mode: 'delivery',
          orderId,
        })),
      },
    ],
    bills: [
      { id: 'a', number: 'AAA', total: 100000, due: 0, quantity: 1, status: 'paid' },
      { id: 'b', number: 'BBB', total: 100000, due: 50000, quantity: 1, status: 'placed' },
      { id: 'c', number: 'CCC', total: 100000, due: 0, quantity: 1, status: 'voided' },
    ],
  } as unknown as Board;
  const groups = reportSections(day, 'Staff');
  expect(groups.find((g) => g.title === 'ROOMS & SERVICE')?.tiles).toHaveLength(12);
  for (const total of [0, 99_999_899, 99_999_900, 100_000_000]) {
    const report = reportSections({ ...day, bills: [{ ...day.bills[0]!, total }] }, 'Staff');
    expect(report.find((g) => g.title.startsWith('DAILY PAYMENTS REPORT'))?.columns).toBe(
      total < 99_999_900 ? 3 : 2,
    );
  }
  expect(
    groups.find((g) => g.deliveries)?.deliveries?.map((r) => [r.room, r.order, r.status]),
  ).toEqual([
    ['007', 'AAA', 'PAID'],
    ['007', 'BBB', 'NOT PAID'],
    ['007', 'CCC', 'VOIDED'],
    ['007', 'Unavailable', 'CHECK'],
  ]);
  expect(groups.find((g) => g.title.startsWith('DAILY PAYMENTS REPORT'))?.tiles).toContainEqual([
    'Billed',
    '2,000.00',
  ]);
});

it('lists repeat extras once per room and order, separating executive value from billed sales', async () => {
  const { reportSections } = await import('./breakfast-summary.js');
  const day = {
    rights: { financial: true },
    rooms: [
      {
        number: '101',
        people: [0, 1].map(() => ({
          status: 'served',
          mode: 'delivery',
          orderId: '1',
          extraOrderIds: ['2'],
        })),
      },
    ],
    bills: [
      {
        id: '1',
        number: 'A',
        dailyNumber: '00001',
        quantity: 1,
        total: 1000000,
        due: 0,
        method: 'manual_pos',
        lines: [
          { service: 'delivery', quantity: 1, total: 100000 },
          { service: 'breakfast', quantity: 2, total: 600000 },
          { service: 'protein', quantity: 3, total: 300000 },
        ],
      },
      {
        id: '2',
        number: 'B',
        quantity: 0,
        total: 200000,
        due: 0,
        method: 'owner_internal',
        lines: [{ service: 'protein', quantity: 2, total: 200000 }],
      },
    ],
  } as unknown as Board;
  const groups = reportSections(day, 'Staff');
  const find = (title: string) => groups.find((g) => g.title === title)!;
  expect(find('ROOMS DELIVERED TO').deliveries).toHaveLength(1);
  expect(find('EXTRA COMPLIMENTARY BREAKFAST').deliveries).toMatchObject([
    { room: '101', order: 'A', quantity: 2, record: '00001', status: 'PAID' },
  ]);
  expect(find('EXTRA BREAKFAST PROTEIN').deliveries).toMatchObject([
    { room: '101', order: 'A', quantity: 3, status: 'PAID' },
    { room: '101', order: 'B', quantity: 2, status: 'EXECUTIVE' },
  ]);
  expect(find('ROOMS & SERVICE').tiles).toContainEqual(['Extra Breakfast Protein', 5]);
  expect(find('DAILY PAYMENTS REPORT · NGN').tiles).toEqual(
    expect.arrayContaining([
      ['Billed', '10,000.00'],
      ['Extra Complimentary Breakfast', '6,000.00'],
      ['Extra Breakfast Protein', '3,000.00'],
      ['Executive', '2,000.00'],
    ]),
  );
});
