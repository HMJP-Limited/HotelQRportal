import { PDFDocument, PDFPage } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { localPdf, templateFor, savedOrder, preparation } from './templates';
import {
  RECEIPT_DESIGNS,
  RECEIPT_PAPERS,
  type ReceiptPaper,
} from '../../../packages/contracts/src/schemas/receipt-printing';

import { outlet, settings } from '../print-fixtures';
const job = {
  id: 'sample-123',
  label: 'Table 4',
  created: Date.now(),
  currency: 'NGN',
  lines: [
    {
      name: 'Rice',
      route: 'kitchen',
      entry: { quantity: 2, unitPriceMinor: 300000, notes: 'No pepper' },
      options: 'Vegetarian',
      allergens: ['Dairy'],
    },
  ],
  body: { payment: { method: 'manual_transfer' }, expectedTotalMinor: 660000 },
  totals: { serviceCharge: 60000, ofWhichVat: 41860 },
};
describe('QR Admin printing', () => {
  it.each(RECEIPT_DESIGNS)(
    'renders $name from the saved profile, including on a cold start',
    async ({ id }) => {
      const paper = (Object.keys(RECEIPT_PAPERS) as ReceiptPaper[])[
        RECEIPT_DESIGNS.findIndex((d) => d.id === id)
      ]!;
      const t = settings(paper);
      t.design = id;
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      try {
        const uri = await localPdf(
          t,
          outlet,
          'HIDDEN STAFF',
          savedOrder(job, 'receipt', false, 'Terminal'),
        );
        const pdf = await PDFDocument.load(uri);
        expect(pdf.getPage(0).getWidth()).toBeCloseTo((RECEIPT_PAPERS[paper].widthMm * 72) / 25.4);
        const lines = draw.mock.calls.map(([s]) => s).join(' ');
        for (const label of [
          'Approved by QR Admin',
          'OFFLINE',
          'No pepper',
          'Service charge',
          'NGN 6,600.00',
          'NGN 418.60',
        ])
          expect(lines).toContain(label);
        expect(lines).not.toMatch(/HIDDEN STAFF|08001231234|Staff receipt lookup/);
      } finally {
        draw.mockRestore();
      }
    },
  );
  it('collates original copies, marks a single repeat, and withholds prices in the kitchen', async () => {
    const t = settings('58mm');
    templateFor(t, outlet, 'kot').copies = 2;
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      for (const copy of [false, true]) {
        draw.mockClear();
        const uri = await localPdf(
          t,
          outlet,
          'Staff',
          savedOrder(job, 'kitchen', copy, 'Terminal'),
        );
        expect((await PDFDocument.load(uri)).getPageCount()).toBe(copy ? 1 : 2);
        const lines = draw.mock.calls.map(([s]) => s).join(' ');
        expect(lines).toContain('DAIRY');
        expect(lines.includes('REPRINT')).toBe(copy);
        expect(lines).not.toMatch(/NGN|VAT|TOTAL|Service charge/);
      }
    } finally {
      draw.mockRestore();
    }
  });
  it('does not invent a style for a different hotel, outlet, document or invalid snapshot', () => {
    const t = settings();
    expect(() => templateFor(t, { ...outlet, id: 'other' }, 'check')).toThrow();
    expect(() => templateFor(t, { ...outlet, propertyId: 'other' }, 'check')).toThrow();
    expect(() => templateFor({ ...t, documents: [] }, outlet, 'sales')).toThrow();
    expect(() => templateFor({ ...t, margin: 7 }, outlet, 'bot')).toThrow();
  });
  it('routes change notices and cancellation details to the bar profile', async () => {
    const t = settings('76mm');
    const doc = preparation(
      {
        id: '1',
        number: 'B-3',
        dailyNumber: '0001',
        revision: 2,
        destination: 'pool',
        source: 'cafe',
        receiving: 'Pool bar',
        origin: 'Cafe',
        location: 'Table 5',
        change: 'Cancelled',
        section: 'drinks',
        print_state: 'pending',
        stage: 'new',
        work: true,
        auto: true,
        manage: true,
        placedAt: new Date().toISOString(),
        lines: [],
        delta: ['REMOVE 2 Tea'],
      },
      false,
    );
    expect(doc.kind).toBe('bot');
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      await localPdf(t, outlet, 'Staff', doc);
      expect(draw.mock.calls.map(([s]) => s).join(' ')).toMatch(
        /B-3.*0001.*Cancelled.*From Cafe.*REMOVE 2 Tea/,
      );
    } finally {
      draw.mockRestore();
    }
  });
});
