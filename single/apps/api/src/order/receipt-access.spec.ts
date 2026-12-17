import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { receiptStaffName } from './document-data.js';
import { OrderService } from './order.service.js';
import { OrderController } from './order.controller.js';
import { buildReceiptPdf } from './receipt-pdf.js';
vi.mock('./receipt-pdf.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./receipt-pdf.js')>()),
  buildReceiptPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
}));
function fixture(change: Record<string, unknown> = {}, firsMode = 'live') {
  const order = {
    id: 'order-1',
    guestSessionId: 'guest-1',
    number: 'TEST/001',
    status: 'delivered',
    invoiceType: 'b2c',
    revision: 3,
    financialRevision: 2,
    currency: 'NGN',
    placedAt: new Date('2026-12-01T10:00:00Z'),
    scheduledFor: null,
    paymentMethod: 'card',
    buyerName: 'Sample Corporate Buyer',
    buyerTin: 'TEST-TIN',
    subtotalMinor: 10000,
    taxMinor: 698,
    serviceChargeMinor: 1000,
    tipMinor: 0,
    totalMinor: 11000,
    isSynthetic: true,
    property: {
      name: 'Example Hotel',
      branding: {
        brandKit: { displayName: 'Branded Hotel', address: 'Asaba', email: 'hotel@example.test' },
      },
      brandAssets: [],
      timeZone: 'Africa/Lagos',
    },
    outlet: { nameI18n: { en: 'Restaurant' } },
    room: null,
    table: { label: '04' },
    items: [
      {
        id: 'item-1',
        menuItemSnapshot: { name: 'Lunch', modifiers: [{ groupId: 'g', optionId: 'o', qty: 1 }] },
        quantity: 1,
        unitPriceMinor: 10000,
        linePriceMinor: 10000,
        status: 'delivered',
      },
    ],
    payments: [
      {
        status: 'captured',
        method: 'card',
        provider: 'test',
        providerRef: 'REF-01',
        amountMinor: 11000,
        refundedAmountMinor: 0,
        capturedAt: new Date(),
        currency: 'NGN',
      },
    ],
    pmsPostings: [],
    firsRecords: [],
    ...change,
  };
  const findUnique = vi.fn(async () => order);
  const transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn({ order: { findUnique } }));
  const service = new OrderService(
    { $transaction: transaction } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    new ConfigService({ 'firs.mode': firsMode }),
  );
  return { service, transaction, findUnique, order };
}

describe('receipt snapshot and issuance access', () => {
  beforeEach(() => vi.clearAllMocks());
  it('renders financial values and metadata from one repeatable-read snapshot', async () => {
    const { service, transaction, findUnique } = fixture();
    const result = await service.getReceiptPdf('order-1', 'guest-1', '80mm');
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(result.fileName).toBe('receipt-TEST-001-80mm.pdf');
    expect(buildReceiptPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        order: expect.objectContaining({
          totalsMinor: expect.objectContaining({ total: '11000' }),
        }),
      }),
      'Branded Hotel',
      expect.objectContaining({
        paper: '80mm',
        destination: 'Table 04',
        billing: { name: 'Sample Corporate Buyer', tin: 'TEST-TIN', kind: 'b2c' },
        timeZone: 'Africa/Lagos',
        payments: [expect.objectContaining({ amountMinor: '11000', reference: 'REF-01' })],
        items: [
          expect.objectContaining({
            modifiers: [],
          }),
        ],
      }),
    );
  });
  it('prints a scoped guest bill before payment, excluding fiscal invoice details', async () => {
    const actor = {
      roles: [{ role: 'front_desk', propertyId: 'hotel', outletId: 'bar' }],
    } as never;
    const { service, findUnique } = fixture({
      status: 'cart_pending',
      invoiceType: 'b2b',
      payments: [],
      isSynthetic: false,
    });
    expect((await service.getStaffOrderPrint('order-1', 'bar', actor)).fileName).toMatch(/^bill-/);
    expect(findUnique.mock.calls[0]).toMatchObject([
      {
        where: {
          id: 'order-1',
          AND: [
            {
              outletId: 'bar',
              isSynthetic: false,
              outlet: { OR: [{ id: 'bar', propertyId: 'hotel' }] },
            },
          ],
        },
      },
    ]);
    expect(buildReceiptPdf).toHaveBeenLastCalledWith(
      expect.objectContaining({ firs: null }),
      expect.any(String),
      expect.objectContaining({ guestBill: true }),
    );
    await expect(
      fixture({ invoiceType: 'b2b' }).service.getStaffOrderPrint('order-1', 'bar', actor),
    ).rejects.toMatchObject({ status: 409 });
  });
  it.each([
    { payments: fixture().order.payments },
    { payments: [], cashCollections: [{ amountMinor: 5000 }] },
    { payments: [], pmsPostings: [{ amountMinor: 11000 }] },
  ])('prints recorded settlements as receipts', async (ledger) => {
    const { service } = fixture(ledger);
    expect(
      (await service.getStaffOrderPrint('order-1', 'bar', { roles: [] } as never)).fileName,
    ).toMatch(/^receipt-/);
    expect(buildReceiptPdf).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.any(String),
      expect.objectContaining({ guestBill: false }),
    );
  });
  it('rejects a receipt owned by another guest without invoking rendering', async () => {
    const { service } = fixture();
    await expect(service.getReceiptPdf('order-1', 'different-guest')).rejects.toMatchObject({
      status: 404,
    });
    expect(buildReceiptPdf).not.toHaveBeenCalled();
  });
  it('keeps pending-payment and B2B clearance gates before rendering', async () => {
    await expect(
      fixture({ status: 'cart_pending' }).service.getReceiptPdf('order-1', 'guest-1'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      fixture({ invoiceType: 'b2b' }).service.getReceiptPdf('order-1', 'guest-1'),
    ).rejects.toMatchObject({ status: 409 });
    expect(buildReceiptPdf).not.toHaveBeenCalled();
  });
  it('honours the property FIRS mode even when the deployment default is disabled', async () => {
    const base = fixture().order;
    await expect(
      fixture(
        {
          invoiceType: 'b2b',
          property: { ...base.property, firsProviderConfig: { mode: 'live' } },
        },
        'disabled',
      ).service.getReceiptPdf('order-1', 'guest-1'),
    ).rejects.toMatchObject({ status: 409 });
    expect(buildReceiptPdf).not.toHaveBeenCalled();
  });
  it('rejects stale cleared invoices for business receipts and omits them from consumer PDFs', async () => {
    const oldInvoice = { status: 'cleared', clearanceOverrideAt: null, invoiceRevision: 1 };
    await expect(
      fixture({ invoiceType: 'b2b', firsRecords: [oldInvoice] }).service.getReceiptPdf(
        'order-1',
        'guest-1',
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(buildReceiptPdf).not.toHaveBeenCalled();
    await fixture({ firsRecords: [oldInvoice] }).service.getReceiptPdf('order-1', 'guest-1');
    expect(buildReceiptPdf).toHaveBeenCalledWith(
      expect.objectContaining({ firs: null }),
      expect.any(String),
      expect.objectContaining({ firsRevisionPending: true }),
    );
  });
  it('includes the verified room on table transfers and preserves the historical VAT rate', async () => {
    const { service } = fixture({
      roomStay: { room: { number: '305' } },
      pmsPostings: [{ amountMinor: 11000, updatedAt: new Date() }],
      payments: [],
      appliedVatRate: '0.05',
    });
    await service.getReceiptPdf('order-1', 'guest-1');
    expect(buildReceiptPdf).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ destination: 'Table 04 · Room 305', vatRate: '0.05' }),
    );
  });
  it('issues a VAT document only for verified data, defaulting to the hotel roll', async () => {
    const property = {
      ...fixture().order.property,
      receiptRegistration: 'RC-123',
      receiptPrintPaper: '80mm',
    };
    const firsRecords = [
      {
        invoiceRevision: 2,
        sandbox: false,
        status: 'reported',
        invoiceNumber: 'INV-TEST',
        merchantTin: 'TEST',
      },
    ];
    const { service } = fixture({ property, firsRecords, appliedVatRate: '0.075' });
    const result = await service.getReceiptPdf('order-1', 'guest-1', undefined, 'vat');
    expect(result.fileName).toBe('vat-TEST-001-80mm.pdf');
    for (const override of [
      { firsRecords: [{ ...firsRecords[0], sandbox: true }] },
      { taxMinor: 500 },
      { buyerName: null },
      { property: { ...property, receiptRegistration: null } },
    ]) {
      await expect(
        fixture({ property, firsRecords, ...override }).service.getReceiptPdf(
          'order-1',
          'guest-1',
          'a4',
          'vat',
        ),
      ).rejects.toMatchObject({ status: 409 });
    }
  });
  it('rejects invalid paper formats before calling the service', async () => {
    const service = { getReceiptPdf: vi.fn() };
    const controller = new OrderController(service as never);
    await expect(
      controller.getReceiptPdf({ id: 'guest-1' } as never, 'order-1', {} as never, 'A0'),
    ).rejects.toMatchObject({ status: 400 });
    expect(service.getReceiptPdf).not.toHaveBeenCalled();
  });
  it('uses the owner-selected layout, paper and margins by default', async () => {
    const base = fixture().order;
    const { service } = fixture({
      property: {
        ...base.property,
        receiptPrintDesign: 'ledger',
        receiptPrintPaper: '58mm',
        receiptPrintMarginMm: 4,
      },
    });
    const result = await service.getReceiptPdf('order-1', 'guest-1');
    expect(result.fileName).toBe('receipt-TEST-001-58mm.pdf');
    expect(buildReceiptPdf).toHaveBeenLastCalledWith(
      expect.anything(),
      'Branded Hotel',
      expect.objectContaining({ design: 'ledger', paper: '58mm', thermalMarginMm: 4 }),
    );
    await service.getReceiptPdf('order-1', 'guest-1', 'letter');
    expect(buildReceiptPdf).toHaveBeenLastCalledWith(
      expect.anything(),
      'Branded Hotel',
      expect.objectContaining({ design: 'ledger', paper: 'letter', thermalMarginMm: 4 }),
    );
  });
  it('leaves paper unset at the controller so the saved hotel default is respected', async () => {
    const service = {
      getReceiptPdf: vi.fn(async () => ({ bytes: new Uint8Array(), fileName: 'receipt.pdf' })),
    };
    const reply = {
      type: vi.fn().mockReturnThis(),
      header: vi.fn().mockReturnThis(),
      send: vi.fn(),
    };
    const controller = new OrderController(service as never);
    await controller.getReceiptPdf({ id: 'guest-1' } as never, 'order-1', reply as never);
    expect(service.getReceiptPdf).toHaveBeenCalledWith('order-1', 'guest-1', undefined);
  });
});

it('attributes split payments to the latest collector, falling back to the order taker only when needed', async () => {
  const db = {
    auditLog: {
      findMany: vi.fn().mockResolvedValue([{ actorId: 'cashier', after: { paymentId: 'p' } }]),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'waiter', name: 'Order Taker' },
        { id: 'cashier', name: 'Pos User' },
        { id: 'cash', name: 'Cash User' },
      ]),
    },
  };
  const order = {
    id: 'a',
    propertyId: 'hotel',
    createdByStaff: 'waiter',
    payments: [
      {
        provider: 'hotel_manual',
        id: 'p',
        paidAt: new Date(100),
        status: 'captured',
        amountMinor: 100,
      },
    ],
    cashCollections: [{ amountMinor: 100, collectorId: 'cash', collectedAt: new Date(50) }],
  };
  const read = () => receiptStaffName(db as never, order as never);
  expect(await read()).toBe('POS USER');
  expect(db.auditLog.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ propertyId: 'hotel', targetId: 'a', actorType: 'staff' }),
    }),
  );
  order.cashCollections[0]!.collectedAt = new Date(200);
  expect(await read()).toBe('CASH USER');
  order.payments = [];
  order.cashCollections = [];
  expect(await read()).toBe('ORDER TAKER');
  order.createdByStaff = '';
  expect(await read()).toBeUndefined();
});
