import { it, expect, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { stockWorksheetPdf } from './stock-worksheet.js';
import {
  standardStyle,
  RECEIPT_PAPERS,
  receiptPrintWidthMm,
  type ReceiptPaper,
} from '@hotelqr/contracts';

it.each(Object.keys(RECEIPT_PAPERS) as ReceiptPaper[])(
  'prints a complete writable stock register on %s',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const items = Array.from({ length: 96 }, (_, i) => ({
        name: 'Johnnie Walker Black Label Reserve ' + i,
        sku: 'TDH-RED-' + String(i).padStart(3, '0'),
        active: i < 91,
      }));
      const bytes = await stockWorksheetPdf({
        hotel: 'Hotel',
        outlet: { name: 'Outside Pool Bar', id: 'pool' },
        zone: 'Africa/Lagos',
        day: '2026-12-27',
        paper,
        items,
      });
      const doc = await PDFDocument.load(bytes);
      const printed = draw.mock.calls.map(([s]) => s);
      for (const { sku } of items) expect(printed.filter((s) => s.includes(sku))).toHaveLength(1);
      for (const label of [
        'Outside Pool Bar',
        'SOLD',
        'COUNT',
        'STOCK TAKING WORKSHEET',
        'Stock count',
        'Internal',
        'Outlet',
        'Sold on',
        '27 Dec 2026',
        'Counted by',
      ])
        expect(printed.filter((s) => s === label)).toHaveLength(doc.getPageCount());
      expect(doc.getPageCount() * 3).toBeLessThanOrEqual(30);
      for (const [s, o] of draw.mock.calls) {
        expect(o!.x!).toBeGreaterThan(0);
        expect(o!.y!).toBeGreaterThan(0);
        expect(o!.x! + o!.font!.widthOfTextAtSize(s, o!.size!)).toBeLessThan(
          (receiptPrintWidthMm(paper) * 72) / 25.4,
        );
      }
    } finally {
      draw.mockRestore();
    }
  },
);

it('sizes rows to the count template and respects branding and staff visibility', async () => {
  const draw = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const sheet: Parameters<typeof stockWorksheetPdf>[0] = {
      hotel: 'Hotel',
      zone: 'Africa/Lagos',
      outlet: { name: 'Inner Bar', id: 'inner' },
      day: '2026-12-27',
      operator: 'Operator',
      contact: 'Reception',
      paper: '76mm',
      items: ['Water', 'Soda'].map((name) => ({ name, sku: name + '-01', active: true })),
    };
    async function render(spacing: 'tight' | 'relaxed') {
      draw.mockClear();
      await stockWorksheetPdf({
        ...sheet,
        style: {
          ...standardStyle('count'),
          spacing,
          font: spacing === 'tight' ? 'standard' : 'large',
          staff: false,
          contact: true,
          footer: 'Verify totals',
        },
      });
      const labels = draw.mock.calls.map(([label]) => label);
      expect(labels).toContain('Reception');
      expect(labels).toContain('Verify totals');
      expect(labels).not.toContain('Staff');
      expect(labels).not.toContain('OPERATOR');
      const row = (name: string) => draw.mock.calls[labels.indexOf(name)]![1]!;
      expect(row('1. Water').size).toBe(spacing === 'tight' ? 8 : 9);
      return row('1. Water').y! - row('2. Soda').y!;
    }
    const tight = await render('tight');
    expect(tight).toBeLessThan(21);
    expect(await render('relaxed')).toBeGreaterThan(tight);
  } finally {
    draw.mockRestore();
  }
});

it('keeps the Ledger heading and 96 single-line products within three A4 pages', async () => {
  const bytes = await stockWorksheetPdf({
    hotel: 'Hotel',
    operator: 'Staff member',
    design: 'ledger',
    zone: 'Africa/Lagos',
    outlet: { name: 'Outside Pool Bar', id: 'pool' },
    day: '2026-12-27',
    paper: 'a4',
    logo: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    items: Array.from({ length: 96 }, (_, i) => ({
      name: 'Product ' + i,
      sku: 'TDH-RED-' + i,
      active: true,
    })),
  });
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
});

it.each(Object.keys(RECEIPT_PAPERS) as ReceiptPaper[])(
  'prints yesterday’s opening count and additions on every Worksheet II page on %s',
  async (paper) => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const items = Array.from({ length: 96 }, (_, i) => ({
        name: 'House lager',
        sku: 'SKU-' + String(i).padStart(3, '0'),
        active: i !== 0,
      }));
      const pdf = await PDFDocument.load(
        await stockWorksheetPdf(
          {
            hotel: 'Hotel',
            zone: 'Africa/Lagos',
            outlet: { name: 'Inner Bar', id: 'bar' },
            paper,
            day: '2026-12-27',
            items,
          },
          paper,
          'receipts',
        ),
      );
      expect(pdf.getTitle()).toContain('Stock Taking Worksheet II');
      const labels = draw.mock.calls.map(([label]) => label);
      for (const label of [
        'STOCK TAKING WORKSHEET II',
        'Stock date',
        '27 Dec 2026',
        'Inner Bar',
        'OPENING',
        'ADDED',
      ]) {
        expect(labels.filter((x) => x === label)).toHaveLength(pdf.getPageCount());
      }
      for (const label of ['SOLD', 'COUNT', 'Sold on']) expect(labels).not.toContain(label);
      for (const item of items) expect(labels.filter((s) => s.includes(item.sku))).toHaveLength(1);
    } finally {
      draw.mockRestore();
    }
  },
);
