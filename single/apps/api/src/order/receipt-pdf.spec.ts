import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { PlaceOrderResponse } from '@hotelqr/contracts';
import {
  buildReceiptPdf,
  receiptMoney,
  receiptSettlement,
  type ReceiptPrintContext,
} from './receipt-pdf.js';

const sample: PlaceOrderResponse = {
  order: {
    id: 'a5199e3c-5a6e-4f58-a4e2-4dd05ab8f925',
    number: 'SAMPLE-20261201-001',
    status: 'delivered',
    revision: 2,
    currency: 'NGN',
    scheduledFor: null,
    items: [
      {
        id: 'fb0302f9-39e4-41f0-8301-bc2d96606995',
        name: 'Jollof rice & grilled chicken',
        quantity: 2,
        lineMinor: '500000',
      },
      {
        id: 'fb0302f9-39e4-41f0-8301-bc2d96606996',
        name: 'Fresh pineapple juice',
        quantity: 1,
        lineMinor: '150000',
      },
    ],
    totalsMinor: {
      itemsSubtotal: '650000',
      ofWhichVat: '45349',
      serviceCharge: '65000',
      gratuity: '35000',
      total: '750000',
    },
  },
  firs: null,
  etaSeconds: 0,
  status: 'delivered',
};
const context: ReceiptPrintContext = {
  synthetic: true,
  placedAt: '2026-12-01T10:15:00Z',
  printedAt: '2026-12-01T11:00:00Z',
  timeZone: 'Africa/Lagos',
  outlet: 'Palm Court',
  destination: 'Table 04',
  paymentMethod: 'card',
  financialRevision: 1,
  hotel: {
    address: 'Chief Godwin Mebgu Street, Asaba, Delta State, Nigeria',
    email: 'support@ternopildew.com',
    website: 'https://www.ternopildew.com',
    phone: '+234 905 031 3992',
  },
  items: [
    {
      id: sample.order.items[0]!.id,
      unitMinor: '250000',
      modifiers: ['1 × Grilled chicken', '1 × Mild spice'],
      notes: 'Sauce on the side',
    },
    { id: sample.order.items[1]!.id, unitMinor: '150000' },
  ],
  payments: [
    {
      method: 'card',
      provider: 'sample-provider',
      reference: 'SAMPLE-NOT-A-REAL-TRANSACTION',
      status: 'captured',
      amountMinor: '750000',
      currency: 'NGN',
      capturedAt: new Date('2026-12-01T10:16:00Z'),
    },
  ],
};

describe('receipt printing', () => {
  it('formats money losslessly and includes an unambiguous currency code', () => {
    expect(receiptMoney('999999999999999999', 'NGN')).toBe('NGN 9,999,999,999,999,999.99');
    expect(receiptMoney('-1', 'USD')).toBe('USD -0.01');
  });
  it('never counts pending or failed payment attempts as money received', () => {
    const payments = ['pending', 'failed', 'authorised'].map((status) => ({
      method: 'card',
      provider: 'test',
      status,
      amountMinor: '750000',
      currency: 'NGN',
    }));
    const result = receiptSettlement('750000', { payments }, 'NGN');
    expect(result.captured).toBe(0n);
    expect(result.balance).toBe(750000n);
    expect(result.status).toBe('Balance outstanding');
    expect(receiptSettlement('750000', {}, 'NGN').status).toBe('Payment not verified');
  });
  it('handles partial payments, refunds, and foreign currency records honestly', () => {
    const result = receiptSettlement(
      '750000',
      {
        payments: [
          {
            ...context.payments![0]!,
            amountMinor: '400000',
            status: 'refunded',
            refundedMinor: '100000',
          },
          { ...context.payments![0]!, currency: 'USD' },
        ],
      },
      'NGN',
    );
    expect(result.captured).toBe(400000n);
    expect(result.refunded).toBe(100000n);
    expect(result.balance).toBe(450000n);
    expect(result.status).toBe('Refund recorded');
  });
  it('does not present pending or unknown refunds as completed, or reversed orders as new debt', () => {
    for (const status of ['refund_initiating', 'refund_pending', 'refund_unknown']) {
      const result = receiptSettlement(
        '750000',
        { payments: [{ ...context.payments![0]!, status, refundedMinor: '750000' }] },
        'NGN',
        'cancelled',
      );
      expect(result.refunded).toBe(0n);
      expect(result.refundUncertain).toBe(true);
      expect(result.status).toBe('Refund confirmation pending');
      expect(result.showBalance).toBe(false);
    }
    for (const state of ['cancelled', 'voided', 'partial_void', 'completed_with_comp']) {
      expect(receiptSettlement('750000', { payments: [] }, 'NGN', state).showBalance).toBe(false);
    }
    expect(
      receiptSettlement(
        '750000',
        { payments: [{ ...context.payments![0]!, status: 'refunded', refundedMinor: '750000' }] },
        'NGN',
        'cancelled',
      ).showBalance,
    ).toBe(false);
  });
  it('distinguishes room postings from cash or card payments', () => {
    const result = receiptSettlement(
      '750000',
      { payments: [], postedToRoomMinor: '750000' },
      'NGN',
    );
    expect(result.captured).toBe(0n);
    expect(result.balance).toBe(0n);
    expect(result.status).toBe('Charged to room');
    expect(receiptSettlement('750000', context, 'NGN').status).toBe('Paid');
  });
  it('produces self-contained branded A4 and compact 80 mm PDFs', async () => {
    const a4Bytes = await buildReceiptPdf(sample, 'Ternopil Dew Hotel & Suite', context);
    const rollBytes = await buildReceiptPdf(sample, 'Ternopil Dew Hotel & Suite', {
      ...context,
      paper: '80mm',
    });
    const a4 = await PDFDocument.load(a4Bytes);
    const roll = await PDFDocument.load(rollBytes);
    expect(a4.getPage(0).getWidth()).toBeCloseTo(595.28);
    expect(a4.getPageCount()).toBe(1);
    expect(roll.getPage(0).getWidth()).toBeCloseTo(226.77);
    expect(roll.getPage(roll.getPageCount() - 1).getHeight()).toBeLessThan(841.89);
    expect(Buffer.from(a4Bytes).subarray(0, 5).toString()).toBe('%PDF-');
    // Optional manual-review artifact export uses this same production renderer.
    if (process.env.RECEIPT_SAMPLE_DIR) {
      const { mkdir, writeFile, readFile } = await import('node:fs/promises');
      await mkdir(process.env.RECEIPT_SAMPLE_DIR, { recursive: true });
      let logo: Uint8Array | undefined;
      if (process.env.RECEIPT_SAMPLE_LOGO) logo = await readFile(process.env.RECEIPT_SAMPLE_LOGO);
      for (const paper of ['a4', '80mm'] as const)
        await writeFile(
          `${process.env.RECEIPT_SAMPLE_DIR}/hotel-receipt-${paper}-SAMPLE.pdf`,
          await buildReceiptPdf(sample, 'Ternopil Dew Hotel & Suite', {
            ...context,
            paper,
            hotel: { ...context.hotel, logo },
          }),
        );
    }
  });
  it('wraps long labels and paginates large orders and FIRS details without renderer failure', async () => {
    const large = structuredClone(sample);
    large.order.items = Array.from({ length: 75 }, (_, n) => ({
      ...sample.order.items[0]!,
      id: `item-${n}`,
      name:
        n === 0
          ? 'Exceptional label '.repeat(350)
          : 'Très délicieux · ' + 'long descriptive item name '.repeat(9),
    }));
    large.firs = {
      provider: 'test',
      invoiceType: 'b2b',
      status: 'cleared',
      invoiceNumber: 'INV-EXAMPLE-001',
      merchantTin: 'TEST-TIN',
      buyer: { name: 'Sample buyer '.repeat(40), tin: 'TEST-BUYER-TIN' },
      firsReference: 'REFERENCE'.repeat(30),
      firsQr: 'https://verify.invalid/SAMPLE-ONLY',
      transmittedAt: null,
      clearedAt: null,
      reportedAt: null,
    };
    for (const paper of ['a4', '80mm'] as const) {
      const bytes = await buildReceiptPdf(large, 'Sample Hotel', { ...context, paper });
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(2);
    }
  }, 30000);
  it('issues the receipt when an oversized multibyte verification URL cannot become a QR', async () => {
    const example = structuredClone(sample);
    example.firs = {
      provider: 'test',
      invoiceType: 'b2c',
      status: 'reported',
      invoiceNumber: 'INV-SAMPLE',
      merchantTin: 'TEST',
      buyer: null,
      firsReference: 'REFERENCE-SAMPLE',
      firsQr: 'https://verify.invalid/' + '界'.repeat(1800),
      transmittedAt: null,
      clearedAt: null,
      reportedAt: null,
    };
    const bytes = await buildReceiptPdf(example, 'Sample Hotel', context);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
  });
  it('handles accents, unsupported pictographs, and corrupt branding without failing issuance', async () => {
    const unicode = structuredClone(sample);
    unicode.order.items[0]!.name = 'Crème brûlée · Jollof 🍚';
    const bytes = await buildReceiptPdf(unicode, 'Hôtel à Asaba', {
      ...context,
      hotel: { logo: Uint8Array.from([1, 2, 3]) },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
  });
});
