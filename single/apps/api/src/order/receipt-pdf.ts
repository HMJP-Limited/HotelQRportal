import { readFile } from 'node:fs/promises';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import type { PlaceOrderResponse } from '@hotelqr/contracts';

export type ReceiptPaper = 'a4' | '80mm';
export interface ReceiptPrintContext {
  paper?: ReceiptPaper;
  hotel?: { address?: string; phone?: string; email?: string; website?: string; logo?: Uint8Array };
  placedAt?: Date | string;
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
  items?: Array<{
    id: string;
    unitMinor: string;
    status?: string;
    modifiers?: string[];
    notes?: string;
  }>;
  payments?: Array<{
    method: string;
    provider: string;
    reference?: string | null;
    status: string;
    amountMinor: string;
    refundedMinor?: string;
    capturedAt?: Date | null;
    currency: string;
  }>;
  postedToRoomMinor?: string;
}
const ink = rgb(0.06, 0.18, 0.15);
const grey = rgb(0.33, 0.39, 0.37);
const rule = rgb(0.8, 0.83, 0.81);
const capturedStates = new Set([
  'captured',
  'refund_initiating',
  'refund_pending',
  'refund_unknown',
  'refunded',
]);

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
    if (payment.currency !== currency || !capturedStates.has(payment.status)) continue;
    captured += BigInt(payment.amountMinor);
    if (['refund_initiating', 'refund_pending', 'refund_unknown'].includes(payment.status)) {
      refundUncertain = true;
      pendingRefund += BigInt(payment.refundedMinor ?? '0');
    } else refunded += BigInt(payment.refundedMinor ?? '0');
  }
  const posted = BigInt(context.postedToRoomMinor ?? '0');
  const balance = BigInt(total) - captured + refunded - posted;
  const known = context.payments !== undefined;
  const adjusted = ['cancelled', 'voided', 'partial_void', 'completed_with_comp'].includes(
    orderStatus,
  );
  // Refunds/cancellations require reconciliation; an original order total is not fresh debt.
  const showBalance = known && !adjusted && !refundUncertain && refunded === 0n;
  const status = !known
    ? 'Payment not verified'
    : refundUncertain
      ? 'Refund confirmation pending'
      : refunded > 0n
        ? 'Refund recorded'
        : adjusted
          ? 'Order adjusted · review settlement'
          : balance > 0n
            ? 'Balance outstanding'
            : posted > 0n
              ? 'Charged to room'
              : captured > 0n
                ? 'Paid'
                : 'No amount due';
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

function words(value: unknown) {
  return String(value ?? '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
function stamp(value: Date | string | undefined, zone: string) {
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
    return date.toISOString();
  }
}

/** Receipt-only renderer and font assets. No dependency on QR cards, staff IDs or reports. */
export async function buildReceiptPdf(
  receipt: PlaceOrderResponse,
  propertyName: string,
  context: ReceiptPrintContext = {},
) {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all([
    document.embedFont(
      await readFile(new URL('../../assets/receipt/inter-400.ttf', import.meta.url)),
      { subset: false },
    ),
    document.embedFont(
      await readFile(new URL('../../assets/receipt/inter-500.ttf', import.meta.url)),
      { subset: false },
    ),
  ]);
  const charset = new Set(regular.getCharacterSet());
  const clean = (value: string) =>
    Array.from(value.normalize('NFC'))
      .filter((c) => c >= ' ' || c === '\n')
      .map((c) => (c === '\n' || charset.has(c.codePointAt(0)!) ? c : '?'))
      .join('');
  document.setTitle(`${propertyName} receipt ${receipt.order.number}`);
  document.setAuthor(propertyName);
  document.setCreator('HotelQR Receipt Printing');
  const thermal = context.paper === '80mm';
  const width = thermal ? 226.77 : 595.28;
  const height = 841.89;
  const margin = thermal ? 14 : 42;
  const content = width - margin * 2;
  const size = thermal ? 8 : 10;
  const lineHeight = thermal ? 12 : 13;
  const zone = context.timeZone ?? 'UTC';
  const settlement = receiptSettlement(
    receipt.order.totalsMinor.total,
    context,
    receipt.order.currency,
  );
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
  const draw = (
    text: string,
    x: number,
    baseline: number,
    font = regular,
    fontSize = size,
    color = ink,
  ) => page.drawText(clean(text), { x, y: baseline, size: fontSize, font, color });
  const newPage = () => {
    if (page) ends.push(y);
    page = document.addPage([width, height]);
    y = height - margin;
    if (document.getPageCount() > 1) {
      for (const line of wrap(propertyName, content, bold)) {
        draw(line, margin, y, bold);
        y -= lineHeight;
      }
      for (const line of wrap(`Receipt ${receipt.order.number} · continued`, content)) {
        draw(line, margin, y, regular, size, grey);
        y -= lineHeight;
      }
      y -= 10;
    }
  };
  const ensure = (space: number) => {
    if (y - space < 58) newPage();
  };
  const text = (value: string, strong = false, color = ink, fontSize = size) => {
    for (const line of wrap(value, content, strong ? bold : regular, fontSize)) {
      ensure(lineHeight);
      draw(line, margin, y, strong ? bold : regular, fontSize, color);
      y -= Math.max(lineHeight, fontSize * 1.25);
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
    y -= 4;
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
    y -= 14;
  };
  const section = (name: string) => {
    ensure(52);
    divider();
    text(name.toUpperCase(), true, ink, thermal ? 8 : 9);
    y -= 5;
  };
  newPage();
  let logo: PDFImage | undefined;
  if (context.hotel?.logo && context.hotel.logo.byteLength <= 2_000_000) {
    try {
      logo = await document.embedPng(context.hotel.logo);
    } catch {
      try {
        logo = await document.embedJpg(context.hotel.logo);
      } catch {
        /* Corrupt artwork must not prevent a receipt. */
      }
    }
  }
  if (logo) {
    const scale = Math.min((thermal ? 140 : 190) / logo.width, 56 / logo.height);
    page!.drawImage(logo, {
      x: margin,
      y: y - logo.height * scale,
      width: logo.width * scale,
      height: logo.height * scale,
    });
    y -= logo.height * scale + 12;
  }
  text(propertyName, true, ink, thermal ? 12 : 19);
  y -= 3;
  for (const value of [
    context.hotel?.address,
    [context.hotel?.phone, context.hotel?.email].filter(Boolean).join(' · '),
    context.hotel?.website,
  ])
    if (value) text(value, false, grey, thermal ? 7 : 9);
  section(context.synthetic ? 'Sample receipt · not valid for payment' : 'Order receipt');
  text(receipt.order.number, true, ink, thermal ? 10 : 14);
  y -= 6;
  text(settlement.status, true);
  text(`Order status: ${words(receipt.order.status)}`, false, grey);
  for (const [label, value] of [
    ['Ordered', stamp(context.placedAt, zone)],
    ['Printed', stamp(context.printedAt ?? new Date(), zone)],
    ['Timezone', zone],
    ['Outlet', context.outlet],
    ['Destination', context.destination],
    ['Payment method', context.paymentMethod ? words(context.paymentMethod) : null],
    ['Financial revision', context.financialRevision?.toString()],
  ])
    if (value) text(`${label}: ${value}`);
  if (receipt.order.scheduledFor) text(`Scheduled: ${stamp(receipt.order.scheduledFor, zone)}`);
  const buyer = context.billing ?? receipt.firs?.buyer;
  if (buyer?.name) {
    section('Billing recipient');
    text(buyer.name);
    if (buyer.tin) text(`Buyer TIN: ${buyer.tin}`);
  }
  section('Items');
  for (const item of receipt.order.items) {
    const detail = context.items?.find((entry) => entry.id === item.id);
    row(
      `${item.quantity} × ${item.name}`,
      receiptMoney(item.lineMinor, receipt.order.currency),
      true,
    );
    if (detail?.unitMinor)
      text(
        `Unit price (selected options included): ${receiptMoney(detail.unitMinor, receipt.order.currency)}`,
        false,
        grey,
        thermal ? 7 : 9,
      );
    for (const modifier of detail?.modifiers ?? [])
      text(`+ ${modifier}`, false, grey, thermal ? 7 : 9);
    const note = detail?.notes ?? item.notes;
    if (note) text(`Note: ${note}`, false, grey, thermal ? 7 : 9);
    if (detail?.status === 'voided' || detail?.status === 'cancelled')
      text(`Line status: ${words(detail.status)}`, true);
    y -= 8;
  }
  section('Totals');
  row(
    'Items subtotal (VAT included)',
    receiptMoney(receipt.order.totalsMinor.itemsSubtotal, receipt.order.currency),
  );
  row(
    'VAT included above',
    receiptMoney(receipt.order.totalsMinor.ofWhichVat, receipt.order.currency),
  );
  row(
    'Service charge',
    receiptMoney(receipt.order.totalsMinor.serviceCharge, receipt.order.currency),
  );
  if (BigInt(receipt.order.totalsMinor.gratuity ?? '0') > 0n)
    row('Gratuity', receiptMoney(receipt.order.totalsMinor.gratuity!, receipt.order.currency));
  row('Order total', receiptMoney(receipt.order.totalsMinor.total, receipt.order.currency), true);
  if (settlement.known) {
    row('Payments captured', receiptMoney(settlement.captured.toString(), receipt.order.currency));
    if (settlement.refunded > 0n)
      row('Refunds recorded', receiptMoney(settlement.refunded.toString(), receipt.order.currency));
    if (settlement.refundUncertain)
      text('Refund is in progress or its outcome is unconfirmed.', false, grey);
    if (settlement.pendingRefund > 0n)
      row(
        'Refund amount awaiting confirmation',
        receiptMoney(settlement.pendingRefund.toString(), receipt.order.currency),
      );
    if (settlement.posted > 0n)
      row(
        'Posted to room account',
        receiptMoney(settlement.posted.toString(), receipt.order.currency),
      );
    if (settlement.showBalance)
      row(
        settlement.balance < 0n ? 'Payment credit' : 'Balance outstanding',
        receiptMoney(
          (settlement.balance < 0n ? -settlement.balance : settlement.balance).toString(),
          receipt.order.currency,
        ),
        true,
      );
    else
      text(
        'Order adjustments or refunds apply. Contact the hotel for the final settlement; no balance due is asserted here.',
        false,
        grey,
        thermal ? 7 : 8,
      );
  }
  text(
    'VAT is included in the item subtotal, not added again. All amounts use the settlement currency.',
    false,
    grey,
    thermal ? 7 : 8,
  );
  if (settlement.posted > 0n)
    text(
      'Room charges settle through the hotel account. This is not a cash-payment confirmation.',
      false,
      grey,
      thermal ? 7 : 8,
    );
  if (context.payments?.length) {
    section('Payment record');
    for (const payment of context.payments) {
      row(
        `${words(payment.method)} · ${words(payment.status)}`,
        receiptMoney(payment.amountMinor, payment.currency),
      );
      text(`Provider: ${payment.provider}`, false, grey);
      if (payment.reference) text(`Reference: ${payment.reference}`, false, grey, thermal ? 7 : 9);
      if (payment.capturedAt)
        text(`Captured: ${stamp(payment.capturedAt, zone)}`, false, grey, thermal ? 7 : 9);
      y -= 5;
    }
  }
  if (context.firsRevisionPending)
    text(
      'An updated e-invoice for this financial revision is pending. Previous invoice details are not reproduced.',
      false,
      grey,
    );
  if (receipt.firs) {
    section(context.firsSandbox ? 'FIRS sandbox · test e-invoice' : 'FIRS e-invoice');
    if (context.firsSandbox) text('Sandbox record — not a live cleared tax invoice.', true);
    for (const [label, value] of [
      ['Invoice', receipt.firs.invoiceNumber],
      ['Status', words(receipt.firs.status)],
      ['Hotel TIN', receipt.firs.merchantTin],
      ['Reference', receipt.firs.firsReference],
    ])
      if (value) text(`${label}: ${value}`);
    if (receipt.firs.firsQr) {
      try {
        let bytes: Uint8Array | undefined;
        if (/^https:\/\//.test(receipt.firs.firsQr) && receipt.firs.firsQr.length <= 2048) {
          bytes = await QRCode.toBuffer(receipt.firs.firsQr, {
            width: 240,
            margin: 4,
            errorCorrectionLevel: 'M',
          });
        } else if (
          /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(receipt.firs.firsQr) &&
          receipt.firs.firsQr.length < 1_000_000
        ) {
          bytes = await sharp(Buffer.from(receipt.firs.firsQr.split(',')[1]!, 'base64'), {
            limitInputPixels: 16_000_000,
          })
            .resize({ width: 500, withoutEnlargement: true })
            .png()
            .toBuffer();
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
  ends.push(y);
  for (const [index, sheet] of document.getPages().entries()) {
    if (thermal) {
      const bottom = Math.max(0, ends[index]! - 50);
      sheet.translateContent(0, -bottom);
      sheet.setSize(width, height - bottom);
    }
    if (index === document.getPageCount() - 1)
      sheet.drawText('Thank you for choosing us.', {
        x: margin,
        y: 35,
        size: 7,
        font: regular,
        color: grey,
      });
    sheet.drawText(
      `HotelQR · ${context.synthetic ? 'SAMPLE · ' : ''}${index + 1} / ${document.getPageCount()}`,
      { x: margin, y: 22, size: 7, font: regular, color: grey },
    );
  }
  return document.save({ useObjectStreams: true });
}
