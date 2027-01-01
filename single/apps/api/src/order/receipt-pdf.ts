import JsBarcode from 'jsbarcode';
import { lookupCode, slipBarcode } from '../payment/collections-policy.js';
import type { PrintStyle } from '@hotelqr/contracts';
import { receiptFont, thermalLogo, receiptCode, invoiceImage } from './receipt-platform.js';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { reportDay, reportPrintDates } from '../reports/print-dates.js';
import {
  RECEIPT_PAPERS,
  receiptPrintWidthMm,
  type PlaceOrderResponse,
  type ReceiptDesign,
  type ReceiptPaper,
} from '@hotelqr/contracts';

export type { ReceiptPaper } from '@hotelqr/contracts';
export const internalOrderSignatures = ['Responsible person signature', 'Staff signature'] as const;
export const documentNames = {
  sales: 'Sales receipt',
  check: 'Guest check',
  digital: 'Detailed digital receipt',
  vat: 'VAT invoice',
  refund: 'Refund receipt',
  reconciliation: 'Payment reconciliation report',
  kot: 'Kitchen order ticket (KOT)',
  bot: 'Bar order ticket (BOT)',
} as const;
export type OrderDocument = keyof typeof documentNames;
export interface ReceiptPrintContext {
  lookup?: 'qr' | 'barcode' | 'off';
  transfer?: {
    bankName: string;
    accountName: string;
    accountNumber: string;
    expires: Date;
    ref: string;
  };
  serviceCount?: {
    unit?: 'tray' | 'person';
    units?: number;
    rateMinor?: number;
    waived: boolean;
  } | null;
  style?: PrintStyle;
  kind?: OrderDocument;
  vatRate?: string | null;
  registration?: string;
  reprint?: boolean;
  promotionMinor?: string;
  promotionName?: string;
  discountMinor?: string;
  adjustedMinor?: string;
  voidMinor?: string;
  originalTotalMinor?: string;
  postedAt?: Date;
  staffNotes?: string | null;
  staffName?: string;
  executiveName?: string;
  settlements?: Array<{
    reference: string;
    provider: string;
    batch: string;
    amountMinor: number;
    currency: string;
    createdAt: Date;
  }>;

  guestBill?: boolean;
  paper?: ReceiptPaper;
  design?: ReceiptDesign;
  thermalMarginMm?: number;
  hotel?: { address?: string; phone?: string; email?: string; website?: string; logo?: Uint8Array };
  supplyDate?: Date | string;
  placedAt?: Date | string;
  executiveRequestedAt?: Date | string;
  executiveDecision?: string;
  localPaymentAt?: Date | string;
  localPaymentStatus?: string;
  printedAt?: Date | string;
  timeZone?: string;
  outlet?: string;
  destination?: string;
  paymentMethod?: string;
  billing?: { name?: string | null; tin?: string | null; kind?: string };
  financialRevision?: number;
  firsSandbox?: boolean;
  firsRevisionPending?: boolean;
  synthetic?: boolean;
  // Local documents never assert a server payment, reservation or verification code.
  local?: {
    title?: string;
    badge: string;
    notices: string[];
    lines: string[];
    omitTotals?: boolean;
  };
  items?: Array<{
    id: string;
    unitMinor: string;
    status?: string;
    allergens?: string[];
    modifiers?: string[];
    notes?: string;
  }>;
  payments?: Array<{
    method: string;
    provider: string;
    reference?: string | null;
    sender?: string;
    transferReference?: string;
    status: string;
    amountMinor: string;
    refundedMinor?: string;
    paidAt?: Date | null;
    capturedAt?: Date | null;
    tenderedMinor?: string;
    cardLastFour?: string | null;
    customerReference?: string;
    providerTransactionId?: string | null;
    currency: string;
  }>;
  postedToRoomMinor?: string;
}
const capturedStates = new Set([
  'captured',
  'refund_initiating',
  'refund_pending',
  'refund_unknown',
  'refunded',
]);

export function hasRecordedPayment(status: string) {
  return capturedStates.has(status);
}

/** Integer arithmetic preserves all minor-unit digits; explicit currency codes print reliably. */
export function receiptMoney(value: string, currency: string) {
  const minor = BigInt(value);
  const absolute = minor < 0n ? -minor : minor;
  return `${currency} ${minor < 0n ? '-' : ''}${(absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(absolute % 100n).toString().padStart(2, '0')}`;
}
export function receiptSettlement(
  total: string,
  context: ReceiptPrintContext,
  currency: string,
  orderStatus = '',
) {
  let captured = 0n;
  let refunded = 0n;
  let pendingRefund = 0n;
  let refundUncertain = false;
  for (const payment of context.payments ?? []) {
    if (payment.currency !== currency || !hasRecordedPayment(payment.status)) continue;
    captured += BigInt(payment.amountMinor);
    if (['refund_initiating', 'refund_pending', 'refund_unknown'].includes(payment.status)) {
      refundUncertain = true;
      pendingRefund += BigInt(payment.refundedMinor ?? '0');
    } else refunded += BigInt(payment.refundedMinor ?? '0');
  }
  const posted = BigInt(context.postedToRoomMinor ?? '0');
  const net =
    BigInt(total) - BigInt(context.discountMinor ?? '0') - BigInt(context.adjustedMinor ?? '0');
  const balance = net - captured + refunded - posted;
  const known = context.payments !== undefined;
  const adjusted = [
    'expired',
    'cancelled',
    'voided',
    'partial_void',
    'completed_with_comp',
  ].includes(orderStatus);
  // Refunds/cancellations require reconciliation; an original order total is not fresh debt.
  const showBalance =
    known &&
    balance > 0n &&
    !refundUncertain &&
    !['cancelled', 'voided', 'expired'].includes(orderStatus) &&
    ((!adjusted && refunded === 0n) || context.adjustedMinor !== undefined);
  const status = !known
    ? 'Payment not verified'
    : refundUncertain
      ? 'Refund confirmation pending'
      : refunded > 0n
        ? refunded >= captured
          ? 'Refunded'
          : 'Partially Refunded'
        : posted > 0n && balance <= 0n
          ? 'Charged to room'
          : balance > 0n
            ? captured + posted > 0n
              ? 'Partially Paid'
              : 'Unpaid'
            : net <= 0n && !captured
              ? 'No amount due'
              : 'Paid';
  return {
    captured,
    refunded,
    pendingRefund,
    refundUncertain,
    posted,
    balance,
    status,
    known,
    showBalance,
  };
}

export function paymentLabel(method: string) {
  switch (method.toLowerCase()) {
    case 'ussd':
      return 'USSD';
    case 'manual_transfer':
    case 'transfer':
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'pos':
    case 'manual_pos':
    case 'pos_terminal':
      return 'POS';
    case 'cash':
    case 'cash_on_delivery':
      return 'Cash';
    case 'room_charge':
      return 'Room Charge';
    case 'loyalty':
    case 'loyalty_points':
      return 'Loyalty points';
    case 'card':
    case 'paystack':
    case 'stripe':
    case 'flutterwave':
    case 'online':
      return 'Card';
    default:
      return 'Payment';
  }
}
export function customerPayments(context: ReceiptPrintContext) {
  return (context.payments ?? [])
    .filter((p) => hasRecordedPayment(p.status) && BigInt(p.amountMinor) > 0n)
    .map((p) => {
      const cash = paymentLabel(p.method) === 'Cash';
      const tendered = cash && p.tenderedMinor ? BigInt(p.tenderedMinor) : 0n;
      const change = tendered - BigInt(p.amountMinor);
      const suffix =
        /^\d{4}$/.test(p.cardLastFour ?? '') && ['Card', 'POS'].includes(paymentLabel(p.method))
          ? ' •••• ' + p.cardLastFour
          : '';
      return {
        method: paymentLabel(p.method) + suffix,
        amount: p.amountMinor,
        currency: p.currency,
        reference: p.customerReference,
        sender: p.sender,
        transferReference: p.transferReference,
        time: stamp(p.paidAt ?? p.capturedAt ?? undefined, context.timeZone ?? 'UTC'),
        tendered: change > 0n ? tendered.toString() : null,
        change: change > 0n ? change.toString() : null,
      };
    });
}
export function vatLabel(rate?: string | null) {
  return rate != null && Number.isFinite(Number(rate))
    ? 'VAT ' + Number((Number(rate) * 100).toFixed(4)) + '% (incl.)'
    : 'VAT (incl.)';
}
function words(value: unknown) {
  return String(value ?? '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
export function stamp(value: Date | string | undefined, zone: string) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/** Receipt-only renderer and font assets. No dependency on QR cards, staff IDs or reports. */
type IssuedOrder = PlaceOrderResponse['order'];
export type PrintableReceipt = {
  order: Pick<IssuedOrder, 'id' | 'currency' | 'number' | 'status' | 'totalsMinor'> &
    Partial<Pick<IssuedOrder, 'dailyNumber' | 'scheduledFor'>> & {
      items: Array<
        Pick<IssuedOrder['items'][number], 'id' | 'quantity' | 'name' | 'lineMinor' | 'notes'>
      >;
    };
  firs?: PlaceOrderResponse['firs'];
};
// One financial breakdown for outlet receipts, kitchen PDFs and direct printers.
export function transactionRows(
  totals: PrintableReceipt['order']['totalsMinor'],
  currency: string,
  context: ReceiptPrintContext,
  settlement: ReturnType<typeof receiptSettlement>,
  paid: ReturnType<typeof customerPayments>,
  row: (label: string, amount: string, strong?: boolean) => void,
  divider: () => void,
  text: (label: string, normal?: boolean) => void,
) {
  const kind = context.kind ?? (context.guestBill ? 'check' : 'sales');
  const money = (v: string | bigint, c: string = currency) => receiptMoney(String(v), c);
  const discount = BigInt(context.discountMinor ?? '0'),
    adjustment = BigInt(context.adjustedMinor ?? '0');
  const net = BigInt(totals.total) - discount - adjustment;
  if (kind !== 'refund') {
    divider();
    const promotion = BigInt(context.promotionMinor ?? '0');
    if (context.originalTotalMinor && context.voidMinor) {
      row('Original total', money(context.originalTotalMinor));
      row('Voided', money(-BigInt(context.voidMinor)));
    }
    if (totals.itemsSubtotal !== totals.total || discount || adjustment || context.voidMinor)
      row('Subtotal', money(totals.itemsSubtotal));
    if (promotion > 0n) {
      row('Discount (included)', money(promotion));
      if (context.promotionName) text(context.promotionName);
    }
    if (discount > 0n) row('Discount', money(-discount));
    if (adjustment > 0n) row('Adjustment', money(-adjustment));
    if (BigInt(totals.serviceCharge) > 0n) {
      const c = context.serviceCount;
      row('Service charge', money(totals.serviceCharge));
      if (
        c?.units &&
        c.unit &&
        c.rateMinor &&
        c.units * c.rateMinor === Number(totals.serviceCharge)
      )
        row(
          String(c.units) +
            ' ' +
            (c.units === 1 ? c.unit : c.unit === 'tray' ? 'trays' : 'people') +
            ' ×',
          money(String(c.rateMinor)),
        );
    }
    if (BigInt(totals.gratuity ?? '0') > 0n) row('Gratuity', money(totals.gratuity!));
    if (BigInt(totals.ofWhichVat) > 0n || kind === 'vat')
      row(vatLabel(context.vatRate), money(totals.ofWhichVat));
    row('TOTAL', money(net > 0n ? net : 0n), true);
  }
  if (
    paid.length ||
    settlement.posted ||
    settlement.refunded ||
    settlement.showBalance ||
    settlement.refundUncertain
  )
    divider();
  for (const entry of paid) {
    row((kind === 'refund' ? 'Original ' : '') + entry.method, money(entry.amount, entry.currency));
    if (entry.tendered && entry.change) {
      row('Tendered', money(entry.tendered, entry.currency));
      row('Change', money(entry.change, entry.currency));
    }
    if (entry.sender) text('From ' + entry.sender, false);
    if (entry.transferReference) text('Transfer ref ' + entry.transferReference, false);
    if (entry.reference) text('Ref ' + entry.reference, false);
    if (kind === 'digital' && paid.length > 1 && entry.time) text(entry.time, false);
  }
  if (settlement.posted > 0n) row('Room charge', money(settlement.posted));
  if (settlement.refunded > 0n) {
    row('Refunded', money(settlement.refunded), true);
    if (settlement.captured > settlement.refunded)
      row('Net paid', money(settlement.captured - settlement.refunded));
  }
  if (settlement.refundUncertain && settlement.pendingRefund > 0n)
    row('Refund pending', money(settlement.pendingRefund));
  if (settlement.showBalance) row('Balance outstanding', money(settlement.balance), true);
}
export async function buildReceiptPdf(
  receipt: PrintableReceipt,
  propertyName: string,
  context: ReceiptPrintContext = {},
) {
  // Dynamic PDF subsetting can lose glyphs on thermal drivers. Embed a complete
  // prebuilt Latin font and restart with the full typeface for any other script.
  try {
    return await renderReceipt(receipt, propertyName, context, 'compact');
  } catch (error) {
    if (!(error instanceof NeedsFullFont)) throw error;
    return renderReceipt(receipt, propertyName, context, 'inter');
  }
}

class NeedsFullFont extends Error {}

async function renderReceipt(
  receipt: PrintableReceipt,
  propertyName: string,
  context: ReceiptPrintContext,
  family: 'compact' | 'inter',
) {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all([
    document.embedFont(await receiptFont(`${family}-400`), { subset: false }),
    document.embedFont(await receiptFont(`${family}-500`), { subset: false }),
  ]);
  const charset = new Set(regular.getCharacterSet());
  const clean = (value: string) =>
    Array.from(value.normalize('NFC'))
      .filter((c) => c >= ' ' || c === '\n')
      .map((c) => {
        if (c === '\n' || charset.has(c.codePointAt(0)!)) return c;
        if (family === 'compact') throw new NeedsFullFont();
        return '?';
      })
      .join('');
  const kind = context.kind ?? (context.guestBill ? 'check' : 'sales');
  const ticket = kind === 'kot' || kind === 'bot',
    internal = kind === 'reconciliation';
  const documentType = context.local?.title ?? documentNames[kind];
  document.setTitle(`${propertyName} ${documentType} ${receipt.order.number}`);
  document.setAuthor(propertyName);
  document.setCreator(propertyName);
  const format = context.paper ?? 'a4';
  const paper = RECEIPT_PAPERS[format];
  const design = context.design ?? 'classic';
  const thermal = paper.thermal;
  // The POS derives its spooler page size from the PDF. Keep the requested
  // media size, but wrap, centre and align within the printer's usable span.
  const pageWidth = (paper.widthMm * 72) / 25.4;
  const width = (receiptPrintWidthMm(format) * 72) / 25.4;
  // Rolls grow to their content; exceptionally long orders continue in bounded 508 mm segments.
  const height = paper.heightMm ? (paper.heightMm * 72) / 25.4 : 1440;
  const rollMargin = Number.isFinite(context.thermalMarginMm)
    ? Math.max(2, Math.min(6, context.thermalMarginMm!))
    : 3;
  const margin = thermal
    ? (rollMargin * 72) / 25.4
    : paper.widthMm < 160
      ? 20
      : context.paper === 'letter'
        ? 30
        : 42;
  const content = width - margin * 2;
  const narrow = paper.widthMm < 65;
  const smallSheet = !thermal && paper.widthMm < 160;
  const style = context.style;
  const size = (thermal ? 8 : paper.widthMm < 160 ? 9 : 10) + (style?.font === 'large' ? 1 : 0);
  const lineHeight = Math.max(
    size * 1.17,
    (thermal ? (design === 'compact' ? 10.5 : 11.5) : smallSheet ? 11 : 12) +
      (style?.spacing === 'tight' ? -1 : style?.spacing === 'relaxed' ? 3 : 0),
  );
  const palette = {
    classic: [0.06, 0.18, 0.15],
    signature: [0.06, 0.22, 0.18],
    minimal: [0.08, 0.09, 0.1],
    ledger: [0.1, 0.17, 0.23],
    compact: [0.1, 0.1, 0.1],
    heritage: [0.25, 0.2, 0.13],
  } as const;
  const selectedInk = palette[design];
  const ink = thermal ? rgb(0, 0, 0) : rgb(selectedInk[0], selectedInk[1], selectedInk[2]);
  const grey = thermal ? rgb(0.18, 0.18, 0.18) : rgb(0.33, 0.39, 0.37);
  const rule = thermal ? rgb(0.35, 0.35, 0.35) : rgb(0.8, 0.83, 0.81);
  const zone = context.timeZone ?? 'UTC';
  const settlement = receiptSettlement(
    receipt.order.totalsMinor.total,
    context,
    receipt.order.currency,
    receipt.order.status,
  );
  if (context.local) {
    settlement.status = context.local.badge;
    settlement.showBalance = false;
  }
  const ownerMeal = context.paymentMethod === 'owner_internal';
  if (ownerMeal) {
    settlement.status = 'Internal';
    settlement.showBalance = false;
  }
  let page: PDFPage;
  let y = 0;
  const ends: number[] = [];
  const widthCache = new Map<string, number>();
  const measured = (text: string, font: PDFFont, fontSize: number) => {
    const key = `${font.name}:${fontSize}:${text}`;
    if (!widthCache.has(key)) widthCache.set(key, font.widthOfTextAtSize(text, fontSize));
    return widthCache.get(key)!;
  };
  const wrap = (text: string, maxWidth: number, font: PDFFont = regular, fontSize = size) => {
    const result: string[] = [];
    for (const paragraph of clean(text).split('\n')) {
      let line = '';
      for (let word of paragraph.split(/\s+/)) {
        if (line && measured(`${line} ${word}`, font, fontSize) > maxWidth) {
          result.push(line);
          line = '';
        }
        while (measured(word, font, fontSize) > maxWidth && word.length > 1) {
          let low = 1,
            high = word.length;
          while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (measured(word.slice(0, mid), font, fontSize) <= maxWidth) low = mid;
            else high = mid - 1;
          }
          result.push(word.slice(0, low));
          word = word.slice(low);
        }
        line = line ? `${line} ${word}` : word;
      }
      if (line) result.push(line);
    }
    return result;
  };
  const footerSpace = thermal ? margin + 9 : margin + 12;
  const draw = (
    text: string,
    x: number,
    baseline: number,
    font = regular,
    fontSize = size,
    color = ink,
  ) => page.drawText(clean(text), { x, y: baseline, size: fontSize, font, color });
  const daily = receipt.order.dailyNumber ? 'Record ID: ' + receipt.order.dailyNumber : '';
  const newPage = () => {
    if (page) ends.push(y);
    page = document.addPage([pageWidth, height]);
    y = height - margin - (thermal ? 9 : 5);
    if (document.getPageCount() > 1) {
      for (const line of wrap(propertyName, content, bold)) {
        draw(line, margin, y, bold);
        y -= lineHeight;
      }
      for (const line of wrap(`${documentType} ${receipt.order.number} · continued`, content)) {
        draw(line, margin, y, regular, size, grey);
        y -= lineHeight;
      }
      if (daily) {
        draw(daily, margin, y, bold, size);
        y -= lineHeight;
      }
      y -= 10;
    }
  };
  const ensure = (space: number) => {
    if (y - space < footerSpace) newPage();
  };
  const text = (value: string, strong = false, color = ink, fontSize = size) => {
    for (const line of wrap(value, content, strong ? bold : regular, fontSize)) {
      ensure(lineHeight);
      draw(line, margin, y, strong ? bold : regular, fontSize, color);
      y -= Math.max(smallSheet ? 10 : lineHeight, fontSize * 1.25);
    }
  };
  const row = (label: string, amount: string, strong = false) => {
    const font = strong ? bold : regular;
    const value = clean(amount);
    const valueWidth = font.widthOfTextAtSize(value, size);
    // Long identifiers/amounts get a full-width value line, never overlap the label.
    if (valueWidth > content * 0.58) {
      text(label, strong);
      text(amount, strong);
      y -= 3;
      return;
    }
    const lines = wrap(label, content - valueWidth - 14, font);
    ensure(Math.min(lines.length * lineHeight + 4, height - margin - 120));
    draw(value, width - margin - valueWidth, y, font);
    for (const line of lines) {
      ensure(lineHeight);
      draw(line, margin, y, font);
      y -= lineHeight;
    }
    y -= thermal ? 1 : smallSheet ? 2 : 3;
  };
  const divider = () => {
    ensure(18);
    y -= 5;
    page.drawLine({
      start: { x: margin, y },
      end: { x: width - margin, y },
      thickness: 0.6,
      color: rule,
    });
    y -= thermal ? 10 : smallSheet ? 10 : 14;
  };
  const section = (name: string) => {
    ensure(52);
    divider();
    text(name.toUpperCase(), true, ink, thermal ? 8 : 9);
    y -= smallSheet ? 3 : 5;
  };
  newPage();
  let logo: PDFImage | undefined;
  if (style?.logo !== false && context.hotel?.logo && context.hotel.logo.byteLength <= 2_000_000) {
    try {
      const image = thermal ? await thermalLogo(context.hotel.logo) : context.hotel.logo;
      logo = await document.embedPng(image);
    } catch {
      try {
        if (!thermal) logo = await document.embedJpg(context.hotel.logo);
      } catch {
        /* Corrupt artwork must not prevent a receipt. */
      }
    }
  }
  const aligned = (
    value: string,
    align: 'left' | 'center' = 'left',
    strong = false,
    fontSize = size,
    color = ink,
  ) => {
    const font = strong ? bold : regular;
    for (const line of wrap(value, content, font, fontSize)) {
      const spacing = Math.max(smallSheet ? 9.5 : lineHeight, fontSize * 1.3);
      ensure(spacing);
      const x =
        align === 'center' ? margin + (content - measured(line, font, fontSize)) / 2 : margin;
      draw(line, x, y, font, fontSize, color);
      y -= spacing;
    }
  };
  const line = (thickness = 0.6, colour = rule, inset = 0) => {
    ensure(10);
    page!.drawLine({
      start: { x: margin + inset, y },
      end: { x: width - margin - inset, y },
      thickness,
      color: colour,
    });
    y -= smallSheet ? 5 : 8;
  };
  const compact = design === 'compact';
  const hotelIdentity = () => {
    if (logo) {
      // Scale the artwork proportionally within the actual printable span.
      const scale = Math.min(
        Math.min(content, thermal ? (compact ? 130 : 156) : smallSheet ? 156 : 210) / logo.width,
        (thermal ? (compact ? 42 : 52) : smallSheet ? 48 : 68) / logo.height,
      );
      const w = logo.width * scale,
        h = logo.height * scale;
      ensure(h + 24);
      page!.drawImage(logo, { x: margin + (content - w) / 2, y: y - h, width: w, height: h });
      y -= h + (thermal ? 14 : 18);
    } else {
      aligned(propertyName, 'center', true, thermal ? (narrow ? 10 : 12) : smallSheet ? 14 : 18);
      y -= 3;
    }
    const contactSize = thermal ? 7 : smallSheet ? 7.5 : 9;
    const contacts =
      style?.contact === false ? [] : [context.hotel?.phone, context.hotel?.email].filter(Boolean);
    const combined = contacts.join(' · ');
    const lines =
      measured(clean(combined), regular, contactSize) <= content ? [combined] : contacts;
    for (const value of [
      kind === 'vat' || style?.contact !== false ? context.hotel?.address : undefined,
      ...lines,
      style?.contact === false ? undefined : context.hotel?.website,
    ]) {
      if (value) aligned(value, 'center', false, contactSize, grey);
    }
    y -= thermal ? (compact ? 9 : 13) : smallSheet ? 14 : 20;
  };
  const kitchen = kind === 'kot';
  const plainHeader = kind === 'bot' || internal;
  if (kind !== 'bot' || style?.logo || style?.contact) hotelIdentity();
  const alignment = plainHeader ? 'left' : 'center';
  if (context.synthetic)
    aligned('SAMPLE · NOT VALID FOR PAYMENT', alignment, true, thermal ? 7 : 10);
  if (internal) aligned('INTERNAL · FINANCE ONLY', 'left', true, 10);
  if (context.reprint)
    aligned('REPRINT · ' + stamp(context.printedAt ?? new Date(), zone), alignment, true);
  if (context.synthetic || context.reprint) y -= thermal ? 5 : 8;
  const ref =
    kind === 'vat' ? (receipt.firs?.invoiceNumber ?? receipt.order.number) : receipt.order.number;
  const title = ownerMeal && kind === 'check' ? 'EXECUTIVE ORDER' : documentType.toUpperCase();
  if (plainHeader) {
    aligned(title, 'left', true, thermal ? 10 : 15);
    aligned(ref, 'left', true, thermal ? 10 : 12);
    if (daily) aligned(daily, 'left', true, thermal ? 10 : 12);
    if (ticket) {
      const units = receipt.order.items.reduce((n, i) => n + i.quantity, 0);
      aligned(
        (kind === 'bot' ? 'DRINKS' : 'PREPARATION') +
          '   /   ' +
          units +
          (units === 1 ? ' unit' : ' units'),
        'left',
        true,
        thermal ? 9 : 11,
      );
    } else aligned('Payment status · ' + settlement.status, 'left', true, 10);
    y -= 5;
  } else {
    const headingSize = smallSheet ? 14 : 17;
    const preferredSize = thermal
      ? compact
        ? 10
        : narrow
          ? 11
          : 12
      : headingSize + (design === 'heritage' ? 2 : design === 'minimal' ? -2 : 0);
    const titleSize = kitchen
      ? Math.min(preferredSize, (content - 1) / measured(title, bold, 1))
      : preferredSize;
    const units = kitchen ? receipt.order.items.reduce((n, item) => n + item.quantity, 0) : 0;
    const badge = kitchen ? units + (units === 1 ? ' unit' : ' units') : settlement.status;
    const refSize = thermal ? (narrow ? 7.5 : 8) : smallSheet ? 9 : 11;
    const badgeSize = thermal ? 7.5 : smallSheet ? 8 : 10;
    const badgeWidth = measured(badge, bold, badgeSize) + (thermal ? 12 : 18);
    // Measure one column so the order and Record ID share a left edge even on narrow rolls.
    const references = [ref];
    if (daily && ref !== receipt.order.number) references.push(receipt.order.number);
    if (daily) references.push(daily);
    const refLines = references.flatMap((value) => wrap(value, content, bold, refSize));
    const refWidth = Math.max(0, ...refLines.map((line) => measured(line, bold, refSize)));
    const refSpacing = Math.max(lineHeight, refSize * 1.3);
    const gap = thermal ? 9 : 14;
    const stacked = refWidth + badgeWidth + gap > content;
    ensure((stacked ? 4 : 3) * lineHeight + refLines.length * refSpacing + 20);
    const side = (content - measured(title, bold, titleSize)) / 2 - 7;
    if (side > 8 && design !== 'minimal' && !compact) {
      const length = design === 'classic' ? Math.min(side, 24) : side;
      for (const start of [margin + side - length, width - margin - side]) {
        const ruleY = y + titleSize * 0.36;
        page!.drawLine({
          start: { x: start, y: ruleY },
          end: { x: start + length, y: ruleY },
          thickness: design === 'signature' ? 1.5 : 0.65,
          color: ink,
        });
        if (design === 'heritage')
          page!.drawLine({
            start: { x: start, y: ruleY - 2.5 },
            end: { x: start + length, y: ruleY - 2.5 },
            thickness: 0.45,
            color: ink,
          });
      }
    }
    aligned(title, 'center', true, titleSize);
    y -= thermal ? (compact ? 3 : 6) : 10;
    const grouped = design !== 'ledger' && design !== 'signature';
    const blockWidth = stacked ? refWidth : refWidth + gap + badgeWidth;
    const left = grouped || stacked ? margin + (content - blockWidth) / 2 : margin;
    for (const [i, line] of refLines.entries()) {
      draw(line, left, y - i * refSpacing, bold, refSize);
    }
    if (stacked) y -= refLines.length * refSpacing + 5;
    const badgeX = stacked
      ? margin + (content - badgeWidth) / 2
      : grouped
        ? left + refWidth + gap
        : width - margin - badgeWidth;
    ensure(badgeSize + 12);
    const solid = badge === 'Paid' && design !== 'minimal';
    page!.drawRectangle({
      x: badgeX + 0.4,
      y: y - 4,
      width: badgeWidth - 0.8,
      height: badgeSize + 6,
      borderWidth: 0.65,
      borderColor: ink,
      color: solid ? ink : rgb(1, 1, 1),
    });
    draw(
      badge,
      badgeX + (badgeWidth - measured(badge, bold, badgeSize)) / 2,
      y,
      bold,
      badgeSize,
      solid ? rgb(1, 1, 1) : ink,
    );
    y -= thermal ? (compact ? 16 : 20) : 25;
    if (!stacked) y -= (refLines.length - 1) * refSpacing;
    if (!grouped) {
      y += 6;
      line(design === 'ledger' ? 0.55 : 1, ink);
      y -= 4;
    }
  }
  const paid = customerPayments(context);
  const latest = [
    ...(context.payments ?? [])
      .filter(
        (p) =>
          p.currency === receipt.order.currency &&
          hasRecordedPayment(p.status) &&
          BigInt(p.amountMinor) > 0n,
      )
      .map((p) => p.paidAt ?? p.capturedAt),
  ]
    .filter((v): v is Date => !!v)
    .sort((a, b) => +b - +a)[0];
  const buyer = context.billing ?? receipt.firs?.buyer;
  const destination = context.destination
    ?.replace(/^Table Table /i, 'Table ')
    .replace(/^Room Room /i, 'Room ');
  const location = [
    context.outlet,
    destination && destination !== 'Pickup' ? '(' + destination + ')' : '',
  ]
    .filter(Boolean)
    .join(' ');
  type Detail = [string, string | null | undefined];
  const details: Detail[] = [
    ['Outlet', location],
    ['Destination', kitchen && destination === 'Pickup' ? destination : null],
    ['Ticket', kitchen ? context.local?.badge : null],
    ['Order time', stamp(context.executiveRequestedAt ?? context.placedAt, zone) ?? 'Unavailable'],
    ['Executive order', context.executiveDecision],
    ['Supply date', kind === 'vat' ? stamp(context.supplyDate ?? context.placedAt, zone) : null],
    [
      'Staff',
      style?.staff !== false && (kind !== 'bot' || style?.staff)
        ? context.staffName?.trim().toUpperCase()
        : null,
    ],
    [
      'Payment time',
      context.local
        ? context.localPaymentAt
          ? stamp(context.localPaymentAt, zone)
          : (context.localPaymentStatus ?? 'Unavailable')
        : latest
          ? stamp(latest, zone)
          : context.postedAt
            ? 'Room posting'
            : ownerMeal
              ? 'Executive'
              : paid.length
                ? 'Unavailable'
                : 'Not paid',
    ],
    ['Posted to room', stamp(context.postedAt, zone)],
    [
      'Scheduled',
      ticket && receipt.order.scheduledFor ? stamp(receipt.order.scheduledFor, zone) : null,
    ],
    ['Customer', kind !== 'bot' ? buyer?.name : null],
    ['Buyer TIN', kind === 'vat' ? buyer?.tin : null],
    ['Supplier', kind === 'vat' && logo ? propertyName : null],
    ['Supplier TIN', kind === 'vat' ? receipt.firs?.merchantTin : null],
    ['Registration', kind === 'vat' ? context.registration : null],
    ...(internal
      ? reportPrintDates({
          zone,
          day: reportDay(context.placedAt ?? new Date(), zone),
          printedAt: context.printedAt,
        })
      : []),
  ];
  const metadata = (fields: Detail[]) => {
    const valid = fields.filter((field): field is [string, string] => Boolean(field[1]));
    if (thermal || (design === 'compact' && !smallSheet)) {
      // A consistent label rail avoids the previous wall of equally weighted text.
      const labelWidth = thermal ? content * 0.36 : 110;
      const gap = thermal ? 5 : 12;
      for (const [label, value] of valid) {
        const labels = wrap(label, labelWidth, regular, thermal ? 7 : 8);
        const values = wrap(value, content - labelWidth - gap, bold, size);
        for (let i = 0; i < Math.max(labels.length, values.length); i++) {
          ensure(lineHeight + 2);
          if (labels[i]) draw(labels[i]!, margin, y, regular, thermal ? 7 : 8, grey);
          if (values[i]) draw(values[i]!, margin + labelWidth + gap, y, bold);
          y -= lineHeight;
        }
        y -= thermal ? 1 : design === 'compact' ? 2 : 5;
      }
    } else {
      const gap = smallSheet ? 16 : 22;
      const count = 3;
      const colWidth = (content - gap * (count - 1)) / count;
      for (let n = 0; n < valid.length; n += count) {
        const columns = valid.slice(n, n + count).map(([label, value]) => ({
          label: wrap(label.toUpperCase(), colWidth, regular, 7.5),
          value: wrap(value, colWidth, bold),
        }));
        ensure(42);
        for (let i = 0; i < Math.max(...columns.map((col) => col.label.length)); i++) {
          ensure(11);
          columns.forEach((col, j) => {
            if (col.label[i])
              draw(col.label[i]!, margin + j * (colWidth + gap), y, regular, 7.5, grey);
          });
          y -= smallSheet ? 9 : 11;
        }
        for (let i = 0; i < Math.max(...columns.map((col) => col.value.length)); i++) {
          ensure(lineHeight);
          columns.forEach((col, j) => {
            if (col.value[i]) draw(col.value[i]!, margin + j * (colWidth + gap), y, bold);
          });
          y -= lineHeight;
        }
        y -= smallSheet ? 4 : 8;
        if (design === 'ledger') line(0.4);
        else y -= smallSheet ? 1 : 3;
      }
    }
  };
  if (details.some(([, v]) => v)) metadata(details);
  const { currency, totalsMinor: totals } = receipt.order;
  const money = (v: string | bigint, c: string = currency) => receiptMoney(String(v), c);
  for (const notice of context.local?.notices ?? []) text(notice, true);
  if (receipt.order.items.length && kind !== 'refund') {
    if (kitchen) section('Preparation');
    else if (thermal) divider();
    else section('Items');
    for (const item of receipt.order.items) {
      const detail = context.items?.find((d) => d.id === item.id);
      const name = item.quantity + ' × ' + item.name;
      if (ticket) {
        ensure(lineHeight * 2);
        y -= 3;
        text(name, true, ink, thermal ? size + 2 : size + 3);
        if (kitchen)
          row(
            detail?.unitMinor && item.quantity > 1 ? '@ ' + money(detail.unitMinor) : 'Amount',
            money(item.lineMinor),
            true,
          );
      } else row(name, money(item.lineMinor), true);
      if (
        !ticket &&
        detail?.unitMinor &&
        (item.quantity > 1 || detail.unitMinor !== item.lineMinor)
      )
        text('@ ' + money(detail.unitMinor), false, grey);
      for (const modifier of detail?.modifiers ?? [])
        if (modifier.trim()) text('+ ' + modifier, false, grey);
      if (ticket && detail?.allergens?.length)
        text('ALLERGENS: ' + detail.allergens.join(', ').toUpperCase(), true);
      const note = detail?.notes ?? item.notes;
      if (note && (ticket || context.local || kind === 'digital'))
        text('Note: ' + note, ticket, grey);
      if (detail?.status === 'voided' || detail?.status === 'cancelled')
        text(words(detail.status), true);
      if (!thermal) y -= 3;
    }
  }
  if (ticket && context.staffNotes) text('Special: ' + context.staffNotes, true);
  if (kitchen && context.local?.omitTotals) {
    divider();
    row(
      'Items total',
      money(receipt.order.items.reduce((n, i) => n + BigInt(i.lineMinor), 0n)),
      true,
    );
  }
  if (kind !== 'bot' && !context.local?.omitTotals) {
    if (kitchen && context.items && context.items.length > receipt.order.items.length)
      text('Order totals include other stations.', true);
    transactionRows(totals, currency, context, settlement, paid, row, divider, (label, normal) =>
      text(label, false, normal === false ? grey : ink),
    );
    if (internal) {
      section('Reconciliation');
      row('Payment records', String(context.payments?.length ?? 0));
      row('Settlement lines', String(context.settlements?.length ?? 0));
      row('Financial revision', String(context.financialRevision));
      row('Captured', money(settlement.captured));
      let ordinal = 0;
      for (const p of context.payments ?? []) {
        ensure(lineHeight * 5);
        section('Payment ' + ++ordinal + ' · ' + paymentLabel(p.method));
        if (p.paidAt) row('Payment time', stamp(p.paidAt, zone) ?? '');
        row([p.method, p.provider, p.status].join(' · '), money(p.amountMinor, p.currency));
        if (p.customerReference) text('Receipt ref: ' + p.customerReference);
        if (p.reference) text('Reference: ' + p.reference);
        if (p.providerTransactionId) text('Transaction: ' + p.providerTransactionId);
        if (p.capturedAt) text('Captured: ' + p.capturedAt.toISOString());
      }
      if (context.settlements?.length) {
        section('Settlement lines');
        const byCurrency = new Map<string, bigint>();
        for (const entry of context.settlements)
          byCurrency.set(
            entry.currency,
            (byCurrency.get(entry.currency) ?? 0n) + BigInt(entry.amountMinor),
          );
        for (const [currency, total] of byCurrency)
          row('Matched settlements · ' + currency, money(String(total), currency), true);
        for (const entry of context.settlements) {
          row(
            entry.provider + ' · ' + entry.batch,
            money(String(entry.amountMinor), entry.currency),
          );
          text(entry.reference + ' · ' + entry.createdAt.toISOString());
        }
      } else text('No settlement lines matched.');
    }
  }
  if (context.local?.lines.length) {
    divider();
    for (const line of context.local.lines) text(line);
  }
  if (!context.local && receipt.firs && (kind === 'vat' || kind === 'digital' || internal)) {
    section(context.firsSandbox ? 'FIRS sandbox · test only' : 'FIRS e-invoice');
    if (kind !== 'vat') text('Supplier TIN: ' + receipt.firs.merchantTin);
    if (receipt.firs.firsReference) text('Reference: ' + receipt.firs.firsReference);
    if (receipt.firs.firsQr) {
      try {
        let bytes: Uint8Array | undefined;
        if (/^https:\/\//.test(receipt.firs.firsQr) && receipt.firs.firsQr.length <= 2048) {
          bytes = await receiptCode(receipt.firs.firsQr, 240);
        } else if (
          /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(receipt.firs.firsQr) &&
          receipt.firs.firsQr.length < 1_000_000
        ) {
          bytes = await invoiceImage(receipt.firs.firsQr.split(',')[1]!);
        }
        if (bytes) {
          const qr = await document.embedPng(bytes);
          ensure(118);
          page!.drawImage(qr, { x: margin, y: y - 96, width: 96, height: 96 });
          y -= 112;
          text('Scan to verify the invoice', false, grey, 8);
        } else
          text('Invoice verification image unavailable. Use the reference above.', false, grey, 8);
      } catch {
        text('Invoice verification image unavailable. Use the reference above.', false, grey, 8);
      }
    }
  }
  if (kind === 'check' && !ownerMeal && !context.local) {
    const transfer = context.transfer;
    if (transfer && transfer.expires > new Date() && settlement.showBalance) {
      line();
      aligned('PAY BY TRANSFER', 'center', true);
      aligned(transfer.bankName, 'center');
      aligned(transfer.accountName, 'center', false, 9);
      aligned(transfer.accountNumber, 'center', true, 15);
      aligned('Send exactly ' + money(settlement.balance), 'center', true);
      aligned('Narration ' + transfer.ref, 'center', true, 9);
      aligned('Valid until ' + stamp(transfer.expires, zone), 'center', false, 8);
      aligned('Use once for this order only', 'center', false, 8);
    }
  }
  const lookup = context.lookup ?? 'barcode';
  if (
    !context.local &&
    !ownerMeal &&
    (kind === 'check' || kind === 'sales') &&
    lookup !== 'off' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(receipt.order.id)
  ) {
    const code = lookup === 'qr' ? lookupCode(receipt.order.id) : slipBarcode(receipt.order.id);
    if (lookup === 'qr') {
      const img = await document.embedPng(await receiptCode(code, 192));
      ensure(94);
      page!.drawImage(img, { x: (pageWidth - 72) / 2, y: y - 73, width: 72, height: 72 });
      y -= 78;
    } else {
      const bars: { encodings?: { data: string }[] } = {};
      JsBarcode(bars, code, { format: 'CODE128', displayValue: false });
      const bits = bars.encodings!.map((e) => e.data).join('');
      // Align modules to whole dots on common 203 dpi receipt printers.
      const dot = 72 / 203;
      const step = Math.min(Math.floor(content / (bits.length + 22) / dot), 3) * dot;
      ensure(60);
      let x = Math.round((pageWidth - step * bits.length) / (2 * dot)) * dot;
      for (const bit of bits) {
        if (bit === '1')
          page!.drawRectangle({ x, y: y - 40, width: step, height: 36, color: rgb(0, 0, 0) });
        x += step;
      }
      y -= 47;
    }
    aligned('STAFF LOOKUP  ' + code, 'center', false, 7, grey);
  }

  const certification =
    'I certify that I checked the prepared items, quantities, changes and allergy instructions against this order before handover.';
  const copySize = thermal ? 8 : 10;
  const spacing = Math.max(smallSheet ? 9.5 : lineHeight, copySize * 1.3);
  const fields = ['Kitchen staff:', 'Signature:', 'Date / time:'];
  // Reserve the full certification and writing space together, including wrapped lines.
  const heading = 'KITCHEN COPY - NOT A RECEIPT';
  const certificationHeight = kitchen
    ? 42 +
      spacing *
        (wrap(heading, content, bold, copySize).length +
          wrap(certification, content, regular, copySize).length) +
      fields.length * (spacing + 10)
    : 0;
  if (ownerMeal) {
    const gap = 17;
    const boxHeight = thermal ? 32 : 42;
    const labelBaselineToBox = 5;
    const labels = internalOrderSignatures.map((label, index) => {
      const name = index === 0 ? context.executiveName : context.staffName;
      return wrap(name ? label + ' · ' + name : label, content, bold);
    });
    const block = boxHeight + labelBaselineToBox;
    ensure(
      certificationHeight +
        block * 2 +
        gap +
        12 +
        labels.reduce((sum, lines) => sum + (lines.length - 1) * lineHeight, 0),
    );
    y -= 8;
    for (const lines of labels) {
      lines.forEach((label, index) => draw(label, margin, y - index * lineHeight, bold, size, ink));
      y -= (lines.length - 1) * lineHeight;
      page!.drawRectangle({
        x: margin,
        y: y - block,
        width: content,
        height: boxHeight,
        borderColor: ink,
        borderWidth: 0.65,
      });
      y -= block + gap;
    }
    y += gap;
  }
  if (kitchen) {
    ensure(certificationHeight);
    if (ownerMeal) y -= 9;
    divider();
    aligned(heading, 'center', true, copySize);
    y -= 4;
    aligned(certification, 'left', false, copySize);
    const start = margin + Math.max(...fields.map((label) => measured(label, bold, copySize))) + 6;
    for (const label of fields) {
      y -= 10;
      draw(label, margin, y, bold, copySize);
      page!.drawLine({
        start: { x: start, y: y - 1 },
        end: { x: margin + content, y: y - 1 },
        thickness: 0.55,
        color: ink,
      });
      y -= spacing;
    }
  }
  const closing = style?.footer ?? (!ticket && !internal ? 'Thank you for choosing us.' : '');
  if (closing) {
    ensure(18);
    y -= 5;
    aligned(closing, 'center', false, thermal ? 7 : 9, grey);
  }
  ends.push(y);
  if (thermal)
    for (const [index, sheet] of document.getPages().entries()) {
      const bottom = Math.max(0, ends[index]! - margin);
      sheet.translateContent(0, -bottom);
      sheet.setSize(pageWidth, height - bottom);
      sheet.resetPosition();
    }
  return document.save({ useObjectStreams: true });
}
