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
it('identifies the same unpaid order on the local guest check and price-free kitchen ticket', async () => {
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
      expect(text.includes('NGN')).toBe(!kitchen);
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
