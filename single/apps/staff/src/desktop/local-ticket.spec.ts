import { standardStyle } from '@hotelqr/contracts';
import type { Templates } from './print-template.js';
import { expect, it, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { localTicket, offlineNumber } from './local-ticket.js';
import type { Entry } from '../lib/order-outbox.js';

const template: Templates = {
  version: 1,
  propertyId: 'h',
  outletId: 'restaurant',
  revision: 1,
  design: 'signature',
  name: 'Test Hotel',
  zone: 'Africa/Lagos',
  margin: 3,
  contact: {},
  automatic: { sales: true, kitchen: true, bar: false },
  documents: (['check', 'kot'] as const).map((kind) => ({
    ...standardStyle(kind),
    kind,
    paper: '76mm',
  })),
};
const item = {
  quantity: 2,
  outletMenuItemId: 'meal',
  unitPriceMinor: 300000,
  selectedModifiers: [],
  notes: 'No pepper',
  key: 'meal',
  name: 'Rice',
  options: 'Vegetarian',
};
const record: Entry = {
  at: Date.now(),
  currency: 'NGN',
  destination: 'Restaurant · Room 314',
  body: {
    outletId: 'restaurant',
    destination: { kind: 'room', id: 'room' },
    requestId: 'ab123456-1234-4567-8000-123456789012',
    expectedTotalMinor: 600000,
    items: [item],
    payment: { method: 'manual_pos' },
  },
  ticket: {
    lines: [item],
    operator: 'Training',
    hotel: 'Test Hotel',
    version: '1',
    terminal: 'Till',
    quote: {
      currency: 'NGN',
      itemsSubtotal: '600000',
      serviceCharge: '0',
      ofWhichVat: '41860',
      total: '600000',
    },
  },
};
it('identifies the same unpaid order on the local guest check and priced kitchen ticket', async () => {
  const draw = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    for (const kitchen of [false, true]) {
      draw.mockClear();
      const bytes = await localTicket(record, kitchen, template);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(1);
      expect(doc.getPage(0).getWidth()).toBeCloseTo((76 * 72) / 25.4);
      const text = draw.mock.calls.map(([s]) => s).join(' ');
      expect(text).toContain('OFFLINE / UNPAID');
      expect(text).toContain(offlineNumber(record));
      expect(text).toContain('No pepper');
      expect(text).toContain('Vegetarian');
      expect(text).toContain('NGN 6,000.00');
      if (kitchen) expect(text).toContain('TICKET TOTAL');
      if (!kitchen) expect(text).toContain('NGN 6,000.00 TOTAL');
    }
  } finally {
    draw.mockRestore();
  }
});
it('paginates long instructions and retains the original order identifier', async () => {
  const entry = {
    ...record,
    ticket: {
      ...record.ticket!,
      lines: Array.from({ length: 50 }, () => ({ ...item, notes: 'x'.repeat(180) })),
    },
  };
  const doc = await PDFDocument.load(await localTicket(entry, true, template));
  expect(doc.getPageCount()).toBeGreaterThan(1);
  expect(offlineNumber(entry)).toBe('L-AB123456');
});

it.each(['58mm', '80mm', 'a4'] as const)(
  'renders merged payments on the combined template with collated originals and one marked copy on %s',
  async (paper) => {
    const { mergedPdf } = await import('../features/till/merged-document.js');
    const t: Templates = {
      ...template,
      documents: [{ ...standardStyle('combined'), kind: 'combined', paper, copies: 2 }],
    };
    const r = {
      batchId: 'B12345',
      outletId: t.outletId,
      currency: 'NGN',
      method: 'manual_pos',
      totalMinor: 150000,
      collectedAt: new Date().toISOString(),
      lines: [
        { number: 'B01', outlet: 'Inner', amountMinor: 50000 },
        { number: 'B02', outlet: 'Pool', amountMinor: 100000 },
      ],
    };
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const original = await PDFDocument.load((await mergedPdf(r, false, t, 'Cashier')).document);
      const text = draw.mock.calls.map(([s]) => s).join(' ');
      expect(text).toMatch(/merged payment receipt/i);
      expect(text).toContain('B01');
      expect(text).toContain('B02');
      const copy = await PDFDocument.load((await mergedPdf(r, true, t, 'Cashier')).document);
      expect(original.getPageCount()).toBe(copy.getPageCount() * 2);
      expect(original.getPage(0).getWidth()).toBeCloseTo(
        ((paper === 'a4' ? 210 : parseInt(paper)) * 72) / 25.4,
        0,
      );
      await expect(mergedPdf({ ...r, totalMinor: 5 }, false, t, 'Cashier')).rejects.toThrow(
        /total/,
      );
    } finally {
      draw.mockRestore();
    }
  },
);
