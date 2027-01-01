import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import sharp from 'sharp';
import {
  standardStyle,
  RECEIPT_DESIGNS,
  RECEIPT_PAPERS,
  type PlaceOrderResponse,
  type ReceiptPaper,
} from '@hotelqr/contracts';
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
    dailyNumber: '000009',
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
      paidAt: new Date('2026-12-01T10:16:00Z'),
      capturedAt: new Date('2026-12-01T10:17:00Z'),
    },
  ],
};

describe('receipt printing', () => {
  it('shows a centered logo in place of the name and the staff member before payment time', async () => {
    const logo = await sharp({
      create: { width: 600, height: 200, channels: 3, background: 'black' },
    })
      .png()
      .toBuffer();
    const images = vi.spyOn(PDFPage.prototype, 'drawImage');
    const words = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      await buildReceiptPdf(sample, 'Duplicate Name', {
        ...context,
        kind: 'sales',
        paper: '80mm',
        staffName: 'Grace Okafor',
        hotel: { ...context.hotel, logo },
      });
      const calls = words.mock.calls.map(([text]) => text);
      expect(calls).not.toContain('Duplicate Name');
      expect(calls).toContain('SALES RECEIPT');
      expect(calls).toContain('Order time');
      expect(calls.indexOf('Order time')).toBeLessThan(calls.indexOf('Payment time'));
      expect(calls).toContain(sample.order.number);
      expect(calls.slice(calls.indexOf('Staff'), calls.indexOf('Payment time') + 1)).toEqual([
        'Staff',
        'GRACE OKAFOR',
        'Payment time',
      ]);
      const image = images.mock.calls[0]![1]!;
      const center = image.x! + image.width! / 2;
      expect(image.width).toBeGreaterThan(120);
      const email = words.mock.calls.find(([text]) => text.includes('support@'))!;
      expect(
        email[1]!.x! + email[1]!.font!.widthOfTextAtSize(email[0], email[1]!.size!) / 2,
      ).toBeCloseTo(center, 1);
    } finally {
      images.mockRestore();
      words.mockRestore();
    }
  });
  it.each(['58mm', '76mm', '80mm', 'a5', 'a4', 'letter'] as const)(
    'leaves two writable signature boxes on internal checks on %s only',
    async (paper) => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      const rectangle = vi.spyOn(PDFPage.prototype, 'drawRectangle');
      try {
        const settings = { ...context, paper, kind: 'check' as const, lookup: 'off' as const };
        const ordinary = await buildReceiptPdf(sample, 'Hotel', settings);
        expect(draw.mock.calls.map(([text]) => text)).not.toContain('Responsible person signature');
        const ordinaryBoxes = rectangle.mock.calls.length;
        draw.mockClear();
        rectangle.mockClear();
        const internal = await buildReceiptPdf(sample, 'Hotel', {
          ...settings,
          paymentMethod: 'owner_internal',
        });
        const labels = draw.mock.calls.map(([text]) => text);
        expect(labels).toContain('Responsible person signature');
        expect(labels).toContain('Staff signature');
        expect(rectangle.mock.calls).toHaveLength(ordinaryBoxes + 2);
        const boxes = rectangle.mock.calls.slice(-2).map(([options]) => options!);
        expect(boxes.every((box) => box.width! > 90 && box.height! >= 30 && box.y! >= 0)).toBe(
          true,
        );
        expect((await PDFDocument.load(internal)).getPageCount()).toBe(
          (await PDFDocument.load(ordinary)).getPageCount(),
        );
      } finally {
        draw.mockRestore();
        rectangle.mockRestore();
      }
    },
  );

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
    expect(result.status).toBe('Unpaid');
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
    expect(result.status).toBe('Partially Refunded');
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
  it.each([true, false])(
    'prints the correct thermal document and payment status (guest bill: %s)',
    async (guestBill) => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      try {
        const bytes = await buildReceiptPdf(sample, 'Test Hotel', {
          ...context,
          synthetic: false,
          paper: '58mm',
          guestBill,
          payments: guestBill ? [] : context.payments,
        });
        const headings = draw.mock.calls.map(([text]) => text);
        expect(headings).toContain(guestBill ? 'GUEST CHECK' : 'SALES RECEIPT');
        expect(headings.join(' ')).toContain(guestBill ? 'Unpaid' : 'Paid');
        expect((await PDFDocument.load(bytes)).getPage(0).getWidth()).toBeCloseTo(164.41, 1);
      } finally {
        draw.mockRestore();
      }
    },
  );
  it.each(['76mm', '80mm'] as const)(
    'fits ledger checks and sales amounts inside a 72 mm print head on %s media',
    async (paper) => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      const rules = vi.spyOn(PDFPage.prototype, 'drawLine');
      const right = ((72 - 2) * 72) / 25.4;
      try {
        for (const guestBill of [true, false]) {
          draw.mockClear();
          rules.mockClear();
          const receipt = structuredClone(sample);
          receipt.order.items = [
            { ...sample.order.items[0]!, name: 'Martell VS', quantity: 1, lineMinor: '8500000' },
          ];
          receipt.order.totalsMinor = {
            itemsSubtotal: '8500000',
            serviceCharge: '790698',
            gratuity: '0',
            ofWhichVat: '593023',
            total: '9290698',
          };
          const bytes = await buildReceiptPdf(receipt, 'Test Hotel', {
            ...context,
            paper,
            thermalMarginMm: 2,
            design: 'ledger',
            synthetic: false,
            guestBill,
            items: [],
            payments: guestBill ? [] : [{ ...context.payments![0]!, amountMinor: '9290698' }],
          });
          const pdf = await PDFDocument.load(bytes);
          expect(pdf.getPage(0).getWidth()).toBeCloseTo((parseInt(paper, 10) * 72) / 25.4);
          const amounts = draw.mock.calls.filter(([text]) => text === 'NGN 92,906.98');
          expect(amounts).toHaveLength(2);
          for (const [value, options] of draw.mock.calls) {
            const end = options!.x! + options!.font!.widthOfTextAtSize(value, options!.size!);
            expect(end).toBeLessThanOrEqual(right + 0.1);
          }
          for (const [line] of rules.mock.calls)
            expect(line.end.x).toBeLessThanOrEqual(right + 0.1);
        }
      } finally {
        draw.mockRestore();
        rules.mockRestore();
      }
    },
  );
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
  it(
    'renders every design on every paper with exact dimensions and complete header fields',
    async () => {
      const proofs = new Set<string>();
      const original = PDFPage.prototype.drawText;
      for (const design of RECEIPT_DESIGNS) {
        for (const paper of Object.keys(RECEIPT_PAPERS) as ReceiptPaper[]) {
          const calls: string[] = [];
          const coordinates: string[] = [];
          const ids: { x: number; y: number }[] = [];
          const spy = vi.spyOn(PDFPage.prototype, 'drawText').mockImplementation(function (
            value,
            options = {},
          ) {
            calls.push(value);
            const x = options.x ?? 0;
            if (value === sample.order.number || value === 'Record ID: 000009')
              ids.push({ x, y: options.y ?? 0 });
            const w = options.font?.widthOfTextAtSize(value, options.size ?? 12) ?? 0;
            expect(x).toBeGreaterThanOrEqual(0);
            const limit =
              paper === '76mm' || paper === '80mm' ? ((72 - 6) * 72) / 25.4 : this.getWidth();
            expect(x + w).toBeLessThanOrEqual(limit + 0.1);
            expect(options.y ?? 0).toBeGreaterThanOrEqual(0);
            coordinates.push(`${value}:${x.toFixed(2)}:${(options.y ?? 0).toFixed(2)}`);
            return original.call(this, value, options);
          });
          let bytes: Uint8Array;
          try {
            bytes = await buildReceiptPdf(sample, 'Ternopil Dew Hotel & Suite', {
              ...context,
              design: design.id,
              paper,
              thermalMarginMm: 6,
              billing: { name: 'Sample Corporate Guest', tin: 'SAMPLE-TIN' },
            });
          } finally {
            spy.mockRestore();
          }
          const pdf = await PDFDocument.load(bytes!);
          expect(calls).toContain('Record ID: 000009');
          expect(ids).toHaveLength(2);
          expect(ids[1]!.x).toBeCloseTo(ids[0]!.x, 3);
          expect(ids[1]!.y).toBeLessThan(ids[0]!.y);
          const spec = RECEIPT_PAPERS[paper];
          for (const page of pdf.getPages()) {
            expect(page.getWidth()).toBeCloseTo((spec.widthMm * 72) / 25.4, 2);
            if (spec.heightMm) expect(page.getHeight()).toBeCloseTo((spec.heightMm * 72) / 25.4, 2);
            else expect(page.getHeight()).toBeLessThanOrEqual(1440);
          }
          const full = calls.join(' ');
          expect(calls.some((text) => text.startsWith('+234') && text.endsWith('·'))).toBe(false);
          for (const phrase of [
            'Palm Court',
            'Table 04',
            'Paid',
            'Sample Corporate Guest',
            'TOTAL',
            'Thank you for choosing us.',
          ])
            expect(full).toContain(phrase);
          for (const privateText of [
            'SAMPLE-TIN',
            'Financial revision',
            'Printed:',
            'HotelQR',
            'sample-provider',
            'Captured:',
            'Payment record',
            'Order status',
            'Timezone',
            'Balance outstanding',
          ])
            expect(full).not.toContain(privateText);
          expect(full.indexOf('Jollof')).toBeGreaterThan(full.indexOf('Palm Court'));
          if (paper === 'a4') proofs.add(coordinates.join('|'));
          if (process.env.RECEIPT_DESIGN_SAMPLE_DIR) {
            const { mkdir, writeFile, readFile } = await import('node:fs/promises');
            await mkdir(process.env.RECEIPT_DESIGN_SAMPLE_DIR, { recursive: true });
            const logo = process.env.RECEIPT_SAMPLE_LOGO
              ? await sharp(await readFile(process.env.RECEIPT_SAMPLE_LOGO))
                  .resize({ width: 900, withoutEnlargement: true })
                  .png()
                  .toBuffer()
              : undefined;
            await writeFile(
              `${process.env.RECEIPT_DESIGN_SAMPLE_DIR}/${design.id}-${paper}-SAMPLE.pdf`,
              await buildReceiptPdf(sample, 'Ternopil Dew Hotel & Suite', {
                ...context,
                design: design.id,
                paper,
                hotel: { ...context.hotel, logo },
              }),
            );
          }
        }
      }
      expect(proofs.size).toBe(RECEIPT_DESIGNS.length);
    },
    process.env.RECEIPT_DESIGN_SAMPLE_DIR ? 240000 : 60000,
  );
  it('does not label cancelled rendered receipts paid or assert a fresh payable balance', async () => {
    const cancelled = structuredClone(sample);
    cancelled.order.status = 'cancelled';
    const original = PDFPage.prototype.drawText;
    const printed: string[] = [];
    const spy = vi
      .spyOn(PDFPage.prototype, 'drawText')
      .mockImplementation(function (value, options) {
        printed.push(value);
        return original.call(this, value, options);
      });
    try {
      await buildReceiptPdf(cancelled, 'Sample Hotel', { ...context, payments: [] });
    } finally {
      spy.mockRestore();
    }
    expect(printed.join(' ')).toContain('Unpaid');
    expect(printed).not.toContain('Paid');
    expect(printed).not.toContain('Balance outstanding');
  });
  it('keeps long 58 mm content within maximum printer margins across continuation segments', async () => {
    const long = structuredClone(sample);
    long.order.number = 'UNBROKEN'.repeat(18);
    long.order.items = Array.from({ length: 20 }, (_, n) => ({
      ...sample.order.items[0]!,
      id: `narrow-${n}`,
      name: 'Long item with options '.repeat(5),
    }));
    const original = PDFPage.prototype.drawText;
    const spy = vi.spyOn(PDFPage.prototype, 'drawText').mockImplementation(function (
      value,
      options = {},
    ) {
      const x = options.x ?? 0;
      const width = options.font?.widthOfTextAtSize(value, options.size ?? 12) ?? 0;
      expect(x).toBeGreaterThanOrEqual((6 * 72) / 25.4 - 0.01);
      expect(x + width).toBeLessThanOrEqual(this.getWidth() - (6 * 72) / 25.4 + 0.1);
      return original.call(this, value, options);
    });
    try {
      const bytes = await buildReceiptPdf(long, 'A Sample Hotel With A Long Property Name', {
        ...context,
        paper: '58mm',
        thermalMarginMm: 6,
        design: 'ledger',
        billing: { name: 'Guest company '.repeat(50), tin: 'TIN'.repeat(100) },
      });
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
    } finally {
      spy.mockRestore();
    }
  }, 30000);
  it('shows only confirmed amounts, customer references and masked card details on split payments', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const cash = {
        ...context.payments![0]!,
        method: 'cash',
        amountMinor: '500000',
        tenderedMinor: '600000',
      };
      await buildReceiptPdf(sample, 'Test Hotel', {
        ...context,
        kind: 'sales',
        synthetic: false,
        vatRate: '0.075',
        payments: [
          cash,
          {
            ...cash,
            method: 'manual_pos',
            cardLastFour: '0987',
            amountMinor: '150000',
            customerReference: 'ABC123',
          },
          { ...cash, method: 'manual_transfer', status: 'pending' },
        ],
      });
      const full = draw.mock.calls.map(([text]) => text).join(' ');
      for (const field of [
        'Partially Paid',
        'POS •••• 0987',
        'VAT 7.5%',
        'Ref ABC123',
        'Cash',
        'Tendered',
        'Change',
        'Balance outstanding',
        '1,000.00',
      ])
        expect(full).toContain(field);
      expect(full).not.toMatch(/Bank Transfer|NOT-A-REAL|sample-provider|Printed|Captured|REPRINT/);
    } finally {
      draw.mockRestore();
    }
  });
  it('marks copies, hides zero values and keeps original payment time', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const order = structuredClone(sample);
      Object.assign(order.order.totalsMinor, {
        gratuity: '0',
        serviceCharge: '0',
        total: '650000',
      });
      await buildReceiptPdf(order, 'Hotel', {
        ...context,
        reprint: true,
        payments: [{ ...context.payments![0]!, amountMinor: '650000' }],
      });
      const full = draw.mock.calls.map(([text]) => text).join(' ');
      expect(full).toContain('REPRINT');
      expect(full).toContain('11:16');
      expect(full).toContain('12:00');
      expect(full).not.toMatch(
        /Service charge|Discount|Gratuity|Balance outstanding|Subtotal|Timezone|Financial revision|Order total/,
      );
    } finally {
      draw.mockRestore();
    }
  });
  it('limits the buyer tax identifier to VAT invoices', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      await buildReceiptPdf(sample, 'Hotel', {
        ...context,
        kind: 'vat',
        billing: { name: 'Company', tin: 'TIN-ONLY-SAMPLE' },
      });
      expect(draw.mock.calls.map(([value]) => value)).toContain('TIN-ONLY-SAMPLE');
    } finally {
      draw.mockRestore();
    }
  });
});

it('keeps a short thermal guest check small enough for low-bandwidth tills', async () => {
  const bytes = await buildReceiptPdf(sample, 'Test Hotel', {
    ...context,
    kind: 'check',
    guestBill: true,
    paper: '76mm',
  });
  expect(bytes.byteLength).toBeLessThan(100000);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
});

it('falls back to full Inter for names outside the compact font', async () => {
  const bytes = await buildReceiptPdf(sample, 'Готель', {
    ...context,
    kind: 'check',
    guestBill: true,
    paper: '76mm',
  });
  expect(bytes.byteLength).toBeGreaterThan(100000);
});

it.each(['barcode', 'qr'] as const)(
  'prints active Guest Check instructions with %s lookup',
  async (lookup) => {
    const spy = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const options = {
        ...context,
        kind: 'check' as const,
        lookup,
        payments: [],
        transfer: {
          bankName: 'Test Bank',
          accountName: 'Hotel',
          accountNumber: '9988776655',
          ref: 'HQABC',
          expires: new Date(Date.now() + 60000),
        },
      };
      await buildReceiptPdf(sample, 'Test Hotel', options);
      const text = () => spy.mock.calls.map((c) => c[0]).join(' ');
      expect(text()).toContain('9988776655');
      expect(text()).toContain('STAFF LOOKUP');
      spy.mockClear();
      await buildReceiptPdf(sample, 'Test Hotel', {
        ...options,
        transfer: { ...options.transfer, expires: new Date(0) },
      });
      expect(text()).not.toContain('9988776655');
    } finally {
      spy.mockRestore();
    }
  },
);

it.each(['check', 'sales'] as const)(
  'prints exactly the selected lookup format on %s',
  async (kind) => {
    const text = vi.spyOn(PDFPage.prototype, 'drawText');
    const images = vi.spyOn(PDFPage.prototype, 'drawImage');
    const bars = vi.spyOn(PDFPage.prototype, 'drawRectangle');
    try {
      for (const lookup of [undefined, 'barcode', 'qr', 'off'] as const) {
        text.mockClear();
        images.mockClear();
        bars.mockClear();
        await buildReceiptPdf(sample, 'Test Hotel', { ...context, kind, lookup, paper: '58mm' });
        const labels = text.mock.calls
          .map(([label]) => label)
          .filter((label) => label.includes('STAFF LOOKUP'));
        expect(labels).toHaveLength(lookup === 'off' ? 0 : 1);
        expect(images.mock.calls).toHaveLength(lookup === 'qr' ? 1 : 0);
        const barcode = !lookup || lookup === 'barcode';
        expect(bars.mock.calls.some(([rect]) => rect?.height === 36 && (rect.width ?? 0) < 2)).toBe(
          barcode,
        );
        if (barcode) expect(labels[0]).toMatch(/\d{20}$/);
        if (lookup === 'qr') expect(labels[0]).toContain('HQA5199E3C5A6E4F58');
      }
    } finally {
      text.mockRestore();
      images.mockRestore();
      bars.mockRestore();
    }
  },
);

it.each(['check', 'sales', 'kot', 'bot', 'digital', 'vat'] as const)(
  'prints both local times on %s and ignores newer failed payments',
  async (kind) => {
    const words = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const p = context.payments![0]!;
      await buildReceiptPdf(sample, 'Hotel', {
        ...context,
        kind,
        payments: [p, { ...p, status: 'failed', paidAt: new Date('2026-12-01T10:50:00Z') }],
      });
      const text = words.mock.calls.map(([str]) => str).join(' ');
      expect(text).toMatch(/Order time.*11:15/i);
      expect(text).toMatch(/Payment time.*11:16/i);
      expect(text.includes('I certify')).toBe(kind === 'kot');
      if (kind === 'kot') expect(text).toContain('Signature:');
    } finally {
      words.mockRestore();
    }
  },
);

it.each(Object.keys(RECEIPT_PAPERS) as ReceiptPaper[])(
  'uses the branded order header and separates kitchen certification from executive signatures on %s',
  async (paper) => {
    const logo = await sharp({
      create: { width: 120, height: 36, channels: 3, background: 'black' },
    })
      .png()
      .toBuffer();
    const labels = vi.spyOn(PDFPage.prototype, 'drawText');
    const images = vi.spyOn(PDFPage.prototype, 'drawImage');
    const rectangles = vi.spyOn(PDFPage.prototype, 'drawRectangle');
    try {
      await buildReceiptPdf(sample, 'Hotel', {
        ...context,
        kind: 'kot',
        paper,
        style: standardStyle('kot'),
        hotel: { logo },
        paymentMethod: 'owner_internal',
        executiveName: 'Kitchen test',
        staffName: 'Test operator',
      });
      const printed = labels.mock.calls.map(([t]) => t).join(' ');
      expect(images).toHaveBeenCalled();
      expect(printed).toContain('KITCHEN ORDER TICKET (KOT)');
      expect(printed).toContain('3 units');
      expect(printed).toContain('PREPARATION');
      expect(printed).toContain('Sauce on the side');
      expect(printed).toContain('Service charge');
      expect(printed).toContain('VAT');
      expect(printed).toContain('NGN 7,500.00');
      expect(printed).toContain('NGN');
      const box = rectangles.mock.calls.at(-1)![0]!;
      const headingIndex = labels.mock.calls.findIndex(([t]) => t.startsWith('KITCHEN COPY'));
      const page = labels.mock.contexts[headingIndex];
      expect(page).toBeDefined();
      expect(page).toBe(
        labels.mock.contexts[labels.mock.calls.findIndex(([t]) => t === 'Date / time:')],
      );
      if (page === rectangles.mock.contexts.at(-1)) {
        const heading = labels.mock.calls[headingIndex]![1]!;
        expect(box.y! - heading.y!).toBeGreaterThan(12);
      } else {
        expect(paper).toBe('a5');
      }
      expect(printed).toContain('Kitchen staff: Signature: Date / time:');
    } finally {
      labels.mockRestore();
      images.mockRestore();
      rectangles.mockRestore();
    }
  },
);

it.each(
  (Object.keys(RECEIPT_PAPERS) as ReceiptPaper[]).flatMap((paper) =>
    (['check', 'sales'] as const).map((kind) => ({ paper, kind })),
  ),
)('matches $kind financial rows on the $paper kitchen copy', async ({ kind, paper }) => {
  const spy = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    async function rows(doc: 'kot' | 'sales' | 'check') {
      spy.mockClear();
      await buildReceiptPdf(sample, 'Hotel', {
        ...context,
        kind: doc,
        paper,
        vatRate: '0.075',
        payments: kind === 'check' ? [] : context.payments,
      });
      const labels = spy.mock.calls.map(([label]) => label);
      if (doc === 'kot') {
        for (const label of [
          'KITCHEN COPY',
          'I certify',
          'Kitchen staff',
          'Signature:',
          'Date / time',
        ])
          expect(labels.join(' ')).toContain(label);
      }
      const start = labels.indexOf('Subtotal');
      expect(start).toBeGreaterThan(-1);
      const end = labels.indexOf(kind === 'check' ? 'Balance outstanding' : 'Card', start);
      expect(end).toBeGreaterThan(start);
      return labels.slice(start - 1, end + 1);
    }
    const kitchen = await rows('kot');
    expect(kitchen).toEqual(await rows(kind));
    expect(kitchen).toEqual(
      expect.arrayContaining([
        'Service charge',
        'NGN 650.00',
        'VAT 7.5% (incl.)',
        'NGN 453.49',
        'TOTAL',
        'NGN 7,500.00',
      ]),
    );
  } finally {
    spy.mockRestore();
  }
});
