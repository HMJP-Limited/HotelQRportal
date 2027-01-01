import {
  ReceiptDesignSchema,
  ReceiptPaperSchema,
  RECEIPT_PAPERS,
} from '../../../../packages/contracts/src/schemas/receipt-printing';
import {
  PrintStyleSchema,
  AutomaticPrintSchema,
} from '../../../../packages/contracts/src/schemas/print-management';
import type { PrintStyle, ReceiptDesign, ReceiptPaper, CurrencyCode } from '@hotelqr/contracts';
import { PDFDocument, decodeFromBase64 } from 'pdf-lib';
import { buildReceiptPdf, type PrintableReceipt } from '../../../api/src/order/receipt-pdf';
type LocalKind = 'sales' | 'check' | 'kot' | 'bot' | 'summary';
export type Templates = {
  rules?: import('@hotelqr/contracts').OutletRule[];
  version: 1;
  propertyId: string;
  outletId: string;
  revision: number;
  name: string;
  zone: string;
  design: ReceiptDesign;
  margin: number;
  logo?: string;
  monochrome?: string;
  contact: { address?: string; phone?: string; email?: string; website?: string };
  automatic: { sales: boolean; kitchen: boolean; bar: boolean };
  documents: (PrintStyle & { kind: string; paper: ReceiptPaper })[];
};

export function templateFor(
  t: Templates,
  o: { id: string; propertyId: string },
  kind: LocalKind | 'combined',
) {
  const doc = t?.documents?.find((d) => d.kind === kind);
  const { kind: key, ...style } = doc || {};
  if (
    t?.version !== 1 ||
    t.outletId !== o.id ||
    t.propertyId !== o.propertyId ||
    !t.name ||
    !t.zone ||
    !key ||
    !doc ||
    !Number.isInteger(t.margin) ||
    t.margin < 2 ||
    t.margin > 6 ||
    !ReceiptDesignSchema.safeParse(t.design).success ||
    !ReceiptPaperSchema.safeParse(doc.paper).success ||
    !PrintStyleSchema.safeParse(style).success ||
    !AutomaticPrintSchema.safeParse(t.automatic).success
  )
    throw Error('Reconnect to sync the QR Admin print template for this outlet.');
  return doc;
}

export type Local = {
  kind: LocalKind;
  template?: 'combined';
  number: string;
  dailyNumber?: string;
  title?: string;
  badge: string;
  notices: string[];
  lines: string[];
  copy?: boolean;
  destination?: string;
  at?: Date | string;
  paidAt?: Date | string | null;
  paymentStatus?: string;
  staff?: string;
  currency?: CurrencyCode;
  vatRate?: string | null;
  adjustedMinor?: string;
  totals?: PrintableReceipt['order']['totalsMinor'];
  items?: {
    name: string;
    qty: number;
    price?: number;
    amount?: number;
    options: string[];
    allergens?: string[];
    notes?: string;
  }[];
};
export async function renderLocal(
  t: Templates,
  o: { id: string; propertyId: string; nameI18n: { en: string } },
  operator: string,
  input: Local,
) {
  const style = templateFor(t, o, input.template ?? input.kind);
  if (input.kind === 'summary') {
    const { documentPdf } = await import('./summary-document.js');
    return new Uint8Array(
      await documentPdf(
        {
          kind: 'X',
          title: 'Summary',
          property: t.name,
          logo: t.logo,
          style,
          design: t.design,
          operator,
          paper: style.paper,
          zone: t.zone,
          issued: new Date().toISOString(),
          outlet: o.nameI18n.en,
          stationLines: input.lines,
        },
        'main',
      ),
    );
  }
  const logo = RECEIPT_PAPERS[style.paper].thermal ? t.monochrome : t.logo;
  const items = input.items || [];
  const bytes = await buildReceiptPdf(
    {
      order: {
        id: '',
        number: input.number,
        dailyNumber: input.dailyNumber,
        currency: input.currency ?? 'NGN',
        status: 'placed',
        totalsMinor: input.totals ?? {
          itemsSubtotal: '0',
          ofWhichVat: '0',
          serviceCharge: '0',
          gratuity: null,
          total: '0',
        },
        items: items.map((i, index) => ({
          id: String(index),
          name: i.name,
          quantity: i.qty,
          lineMinor: String(i.amount ?? i.qty * (i.price ?? 0)),
          notes: i.notes,
        })),
      },
    },
    t.name,
    {
      kind: input.kind,
      vatRate: input.vatRate,
      adjustedMinor: input.adjustedMinor,
      style,
      paper: style.paper,
      design: t.design,
      hotel: { ...t.contact, logo: style.logo && logo ? decodeFromBase64(logo) : undefined },
      thermalMarginMm: t.margin,
      timeZone: t.zone,
      outlet: o.nameI18n.en,
      destination: input.destination,
      staffName: input.staff ?? operator,
      placedAt: input.at,
      localPaymentAt: input.paidAt ?? undefined,
      localPaymentStatus: input.paymentStatus,
      reprint: input.copy,
      items: items.map((i, index) => ({
        id: String(index),
        unitMinor: String(i.amount != null ? Math.round(i.amount / i.qty) : (i.price ?? 0)),
        modifiers: i.options,
        allergens: i.allergens,
      })),
      local: {
        title: input.title,
        badge: input.badge,
        notices: input.notices,
        lines: input.lines,
        omitTotals: !input.totals,
      },
    },
  );
  if (style.copies === 1 || input.copy) return bytes;
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPageIndices();
  for (let i = 1; i < style.copies; i++) {
    for (const page of await doc.copyPages(doc, pages)) doc.addPage(page);
  }
  return doc.save();
}
