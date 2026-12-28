import { it, expect, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { stockWorksheetPdf } from './stock-worksheet.js';
import { RECEIPT_PAPERS, receiptPrintWidthMm, type ReceiptPaper } from '@hotelqr/contracts';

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
        'Sold on 27 Dec 2026',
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
