import { describe, expect, it, vi } from 'vitest';
import { writeFile, mkdir } from 'node:fs/promises';
import { PDFDocument, PDFPage } from 'pdf-lib';
import type { PlaceOrderResponse } from '@hotelqr/contracts';
import {
  buildReceiptPdf,
  documentNames,
  type OrderDocument,
  type ReceiptPrintContext,
} from './receipt-pdf.js';
import { buildFolioPdf } from '../pms/folio-pdf.js';

const hotel = 'Ternopil Dew Hotel & Suite';
const date = new Date('2026-12-17T17:35:00Z');
const directory = process.env.RECEIPT_EXAMPLES;
async function save(name: string, bytes: Uint8Array) {
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(directory + '/' + name + '.pdf', bytes);
}
const sample: PlaceOrderResponse = {
  status: 'delivered',
  etaSeconds: 0,
  order: {
    id: 'hidden-order',
    number: 'SAMPLE-0042',
    dailyNumber: '00042',
    revision: 4,
    status: 'delivered',
    scheduledFor: null,
    currency: 'NGN',
    items: [
      { id: 'rice', name: 'Jollof rice & chicken', quantity: 1, lineMinor: '850000' },
      { id: 'drink', name: 'Malta Guinness', quantity: 2, lineMinor: '200000' },
    ],
    totalsMinor: {
      itemsSubtotal: '1050000',
      ofWhichVat: '73256',
      serviceCharge: '0',
      gratuity: null,
      total: '1050000',
    },
  },
  firs: null,
};
const payment = {
  method: 'manual_pos',
  provider: 'hotel_manual',
  reference: 'internal-key',
  paidAt: date,
  capturedAt: new Date(+date + 60000),
  status: 'captured',
  currency: 'NGN',
  amountMinor: '1050000',
};
const base: ReceiptPrintContext = {
  paper: '80mm',
  design: 'classic',
  synthetic: true,
  hotel: { address: 'Sample address, Asaba, Delta State' },
  placedAt: new Date(+date - 600000),
  timeZone: 'Africa/Lagos',
  outlet: 'Inner Bar',
  destination: 'Table 1',
  vatRate: '0.075',
  financialRevision: 4,
  items: [
    { id: 'rice', unitMinor: '850000', modifiers: ['Grilled chicken'], notes: 'Sauce on the side' },
    { id: 'drink', unitMinor: '100000' },
  ],
  payments: [payment],
};
describe('Document types', () => {
  it('generates separate audiences and compact payment rows for the same order', async () => {
    for (const kind of Object.keys(documentNames) as OrderDocument[]) {
      const data = structuredClone(sample);
      const context: ReceiptPrintContext = { ...base, kind };
      if (kind === 'check') context.payments = [];
      if (kind === 'reconciliation' || kind === 'digital') context.paper = 'a4';
      if (kind === 'refund')
        context.payments = [{ ...payment, status: 'refunded', refundedMinor: '200000' }];
      if (kind === 'vat') {
        context.firsSandbox = true;
        context.registration = 'RC-SAMPLE';
        context.billing = { name: 'Sample Guest' };
        data.firs = {
          invoiceNumber: 'INV-SAMPLE-0042',
          merchantTin: 'TEST-ONLY',
          provider: 'test',
          status: 'cleared',
          invoiceType: 'b2c',
          buyer: null,
          firsReference: 'SAMPLE',
          firsQr: null,
          transmittedAt: null,
          clearedAt: null,
          reportedAt: null,
        };
      }
      if (kind === 'kot' || kind === 'bot')
        data.order.items = data.order.items.filter(
          (item) => item.id === (kind === 'kot' ? 'rice' : 'drink'),
        );
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      try {
        const bytes = await buildReceiptPdf(data, hotel, context);
        const full = draw.mock.calls.map(([text]) => text).join(' ');
        expect(full).toContain(documentNames[kind].toUpperCase());
        expect(full).toContain('Record ID: 00042');
        expect(full).toContain('SAMPLE-0042');
        if (kind !== 'reconciliation') {
          expect(full).not.toMatch(
            /hidden-order|internal-key|hotel_manual|Captured:|Financial revision|Order status|Timezone|HotelQR/,
          );
        } else expect(full).toContain('internal-key');
        if (kind === 'sales') {
          expect(full).toContain('Inner Bar (Table 1)');
          expect(full).toContain('18:35');
          expect(full).not.toContain('18:36');
          expect(full).toContain('POS');
          expect(full).toContain('VAT 7.5%');
          expect(full).not.toMatch(
            /Subtotal|Balance outstanding|Service charge|Refunded|Printed|Tendered|Change/,
          );
        }
        if (kind === 'refund') expect(full).toContain('Partially Refunded');
        if (kind === 'kot' || kind === 'bot') {
          if (kind === 'kot') {
            expect(full).toContain('NGN 8,500.00');
            expect(full).toContain('VAT 7.5% (incl.)');
            expect(full).toContain('NGN 10,500.00 TOTAL');
            expect(full).toContain('Order totals include other stations.');
            expect(full).toContain('Kitchen staff: Signature: Date / time:');
          } else expect(full).not.toMatch(/TOTAL|NGN|Paid|VAT|POS/);
          expect(full).not.toContain(kind === 'kot' ? 'Malta' : 'Jollof');
        }
        await save(kind, bytes);
        if (kind === 'vat')
          await save('vat-a4', await buildReceiptPdf(data, hotel, { ...context, paper: 'a4' }));
      } finally {
        draw.mockRestore();
      }
    }
  }, 30000);
  it('renders credit, cash change and a partial balance on narrow paper', async () => {
    const bytes = await buildReceiptPdf(sample, hotel, {
      ...base,
      paper: '58mm',
      discountMinor: '50000',
      payments: [
        { ...payment, amountMinor: '300000', method: 'manual_transfer' },
        { ...payment, amountMinor: '600000', method: 'cash', tenderedMinor: '650000' },
      ],
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    await save('split-58mm', bytes);
  });
  it('marks copies once, retains the original payment time and masks card information', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const bytes = await buildReceiptPdf(sample, hotel, {
        ...base,
        reprint: true,
        printedAt: new Date(+date + 3600000),
        payments: [
          { ...payment, method: 'card', cardLastFour: '1234', customerReference: 'ABC123' },
        ],
      });
      const full = draw.mock.calls.map(([text]) => text).join(' ');
      expect(full.match(/REPRINT/g)).toHaveLength(1);
      expect(full).toContain('Card •••• 1234');
      expect(full).toContain('18:35');
      expect(full).toContain('19:35');
      expect(full).not.toMatch(/18:36|internal-key/);
      await save('reprint', bytes);
    } finally {
      draw.mockRestore();
    }
  });
  it('combines accommodation, posted expenses and deposits on A4', async () => {
    const bytes = await buildFolioPdf({
      hotel,
      zone: 'Africa/Lagos',
      reference: 'SAMPLE · NOT VALID FOR PAYMENT',
      rooms: ['204', '303'],
      arrival: date,
      amounts: {
        revision: 1,
        accommodation: 7500000,
        other: 100000,
        paid: 5000000,
        currency: 'NGN',
      },
      charges: [
        { date, order: 'SAMPLE-0042', outlet: 'Inner Bar', amount: 1050000, currency: 'NGN' },
      ],
    });
    expect((await PDFDocument.load(bytes)).getPage(0).getWidth()).toBeCloseTo(595.28);
    await save('folio', bytes);
  });
});
