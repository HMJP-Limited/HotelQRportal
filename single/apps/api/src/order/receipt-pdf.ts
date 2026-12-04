import { readFile } from 'node:fs/promises';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import {
  RECEIPT_PAPERS,
  type PlaceOrderResponse,
  type ReceiptDesign,
  type ReceiptPaper,
} from '@hotelqr/contracts';

export type { ReceiptPaper } from '@hotelqr/contracts';
export interface ReceiptPrintContext {
  guestBill?: boolean;
  paper?: ReceiptPaper;
  design?: ReceiptDesign;
  thermalMarginMm?: number;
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
  const balance = BigInt(total) - captured + refunded - posted;
  const known = context.payments !== undefined;
  const adjusted = [
    'expired',
    'cancelled',
    'voided',
    'partial_void',
    'completed_with_comp',
  ].includes(orderStatus);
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
  const documentType = context.guestBill ? 'Guest bill' : 'Order receipt';
  document.setTitle(`${propertyName} ${documentType} ${receipt.order.number}`);
  document.setAuthor(propertyName);
  document.setCreator('HotelQR Receipt Printing');
  const paper = RECEIPT_PAPERS[context.paper ?? 'a4'];
  const design = context.design ?? 'classic';
  const thermal = paper.thermal;
  const width = (paper.widthMm * 72) / 25.4;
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
  const size = thermal ? 8 : paper.widthMm < 160 ? 9 : 10;
  const lineHeight = thermal ? (design === 'compact' ? 10.5 : 11.5) : smallSheet ? 11 : 12;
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
  const provenance = [
    `Printed: ${stamp(context.printedAt ?? new Date(), zone)} · ${zone}`,
    context.financialRevision === undefined
      ? null
      : `Financial revision: ${context.financialRevision}`,
  ]
    .filter((value): value is string => Boolean(value))
    .flatMap((value) => wrap(value, content, regular, 7));
  const footerSpace = Math.max(58, provenance.length * 9 + 38);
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
      for (const line of wrap(`${documentType} ${receipt.order.number} · continued`, content)) {
        draw(line, margin, y, regular, size, grey);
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
    y -= smallSheet ? 2 : 3;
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
    y -= smallSheet ? 10 : 14;
  };
  const section = (name: string) => {
    ensure(52);
    divider();
    text(name.toUpperCase(), true, ink, thermal ? 8 : 9);
    y -= smallSheet ? 3 : 5;
  };
  newPage();
  let logo: PDFImage | undefined;
  if (context.hotel?.logo && context.hotel.logo.byteLength <= 2_000_000) {
    try {
      const image = thermal
        ? await sharp(context.hotel.logo, { limitInputPixels: 16_000_000 })
            .grayscale()
            .png()
            .toBuffer()
        : context.hotel.logo;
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
  const hotelIdentity = (align: 'left' | 'center', compact = false) => {
    if (smallSheet) {
      // A5 uses a compact letterhead: retain both the logo and legal hotel identity
      // without spending half of the small sheet on a stacked masthead.
      const logoWidth = logo ? Math.min(80, logo.width * (28 / logo.height)) : 0;
      const left = logo ? margin + logoWidth + 14 : margin;
      const available = width - margin - left;
      if (logo)
        page!.drawImage(logo, {
          x: margin,
          y: y - logo.height * (logoWidth / logo.width),
          width: logoWidth,
          height: logo.height * (logoWidth / logo.width),
        });
      y -= 13;
      for (const value of wrap(propertyName, available, bold, 13)) {
        ensure(17);
        draw(value, left, y, bold, 13);
        y -= 17;
      }
      y -= 2;
      for (const contact of [
        context.hotel?.address,
        [context.hotel?.phone, context.hotel?.email].filter(Boolean).join(' · '),
        context.hotel?.website,
      ]) {
        if (contact)
          for (const value of wrap(contact, available, regular, 7.5)) {
            ensure(9.5);
            draw(value, left, y, regular, 7.5, grey);
            y -= 9.5;
          }
      }
      y -= 3;
      return;
    }
    const nameSize = thermal ? (compact ? 10 : narrow ? 11 : 12) : compact || smallSheet ? 16 : 20;
    if (logo) {
      const maximumWidth = Math.min(
        content,
        thermal ? (compact ? 100 : 130) : smallSheet ? 120 : compact ? 140 : 190,
      );
      const scale = Math.min(
        maximumWidth / logo.width,
        (compact || smallSheet ? 32 : thermal ? 42 : 52) / logo.height,
      );
      const logoWidth = logo.width * scale,
        logoHeight = logo.height * scale;
      ensure(logoHeight + 10);
      page!.drawImage(logo, {
        x: align === 'center' ? margin + (content - logoWidth) / 2 : margin,
        y: y - logoHeight,
        width: logoWidth,
        height: logoHeight,
      });
      y -= logoHeight + nameSize * 0.8 + 8;
    }
    aligned(propertyName, align, true, nameSize);
    y -= compact || smallSheet ? 1 : 4;
    for (const value of [
      context.hotel?.address,
      [context.hotel?.phone, context.hotel?.email].filter(Boolean).join(' · '),
      context.hotel?.website,
    ])
      if (value) aligned(value, align, false, thermal ? 7 : smallSheet ? 7.5 : 8.5, grey);
    y -= compact ? 4 : smallSheet ? 6 : 12;
  };
  const statusBand = (outline: boolean) => {
    const pad = smallSheet || thermal ? 6 : 9;
    const lines = wrap(settlement.status, content - pad * 2, bold, thermal ? 8 : 10);
    const bandHeight = lines.length * lineHeight + pad * 2;
    ensure(bandHeight + 8);
    if (outline)
      page!.drawRectangle({
        x: margin,
        y: y - bandHeight + 3,
        width: content,
        height: bandHeight,
        borderColor: ink,
        borderWidth: design === 'heritage' ? 0.8 : 0.5,
      });
    y -= pad;
    for (const status of lines) {
      draw(
        status,
        margin + (content - measured(status, bold, thermal ? 8 : 10)) / 2,
        y,
        bold,
        thermal ? 8 : 10,
      );
      y -= lineHeight;
    }
    y -= pad + 8;
  };
  const receiptTitle = (align: 'left' | 'center', large = true) => {
    aligned(
      context.synthetic ? 'SAMPLE · NOT VALID FOR PAYMENT' : documentType.toUpperCase(),
      align,
      true,
      thermal ? 7 : 8,
      grey,
    );
    y -= smallSheet ? 1 : 3;
    aligned(
      receipt.order.number,
      align,
      true,
      thermal ? (large ? 11 : 9) : smallSheet ? 13 : large ? 17 : 13,
    );
    y -= smallSheet ? 4 : large ? 8 : 4;
  };
  // These are intentionally independent receipt compositions, not colour aliases.
  switch (design) {
    case 'classic':
      hotelIdentity('center');
      line();
      receiptTitle('center');
      statusBand(true);
      break;
    case 'signature':
      line(2.2, ink);
      y -= 3;
      hotelIdentity('left');
      receiptTitle('left');
      aligned(settlement.status, 'left', true, thermal ? 9 : 11);
      y -= 7;
      line(1.2, ink);
      break;
    case 'minimal':
      hotelIdentity('left', true);
      y -= thermal ? 5 : 12;
      receiptTitle('left');
      aligned(settlement.status, 'left', true);
      y -= thermal ? 10 : 18;
      break;
    case 'ledger':
      hotelIdentity('left', true);
      line(1.2, ink);
      receiptTitle('left', false);
      statusBand(true);
      break;
    case 'compact':
      hotelIdentity('center', true);
      receiptTitle('left', false);
      aligned(settlement.status, 'left', true, 8);
      y -= 5;
      break;
    case 'heritage':
      line(1.2, ink);
      line(0.5, ink, thermal ? 4 : 12);
      hotelIdentity('center');
      line(0.5, ink, thermal ? 4 : 12);
      receiptTitle('center');
      aligned(settlement.status, 'center', true);
      y -= 5;
      line(1.2, ink);
      break;
  }
  type Detail = [string, string | null | undefined];
  const details: Detail[] = [
    ['Ordered', stamp(context.placedAt, zone)],
    ['Order status', words(receipt.order.status)],
    ['Outlet', context.outlet],
    ['Location', context.destination],
    ['Payment method', context.paymentMethod ? words(context.paymentMethod) : null],
    ['Timezone', zone],
    ['Scheduled', receipt.order.scheduledFor ? stamp(receipt.order.scheduledFor, zone) : null],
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
        y -= design === 'compact' ? 2 : 5;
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
  metadata(details);
  const buyer = context.billing ?? receipt.firs?.buyer;
  if (buyer?.name || buyer?.tin) {
    y -= 3;
    metadata([
      ['Bill to', buyer.name],
      ['Buyer TIN', buyer.tin],
    ]);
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
        thermal ? 7 : smallSheet ? 8 : 9,
      );
    for (const modifier of detail?.modifiers ?? [])
      text(`+ ${modifier}`, false, grey, thermal ? 7 : smallSheet ? 8 : 9);
    const note = detail?.notes ?? item.notes;
    if (note) text(`Note: ${note}`, false, grey, thermal ? 7 : smallSheet ? 8 : 9);
    if (detail?.status === 'voided' || detail?.status === 'cancelled')
      text(`Line status: ${words(detail.status)}`, true);
    y -= smallSheet ? 5 : 8;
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
    'VAT is included above. Totals use the settlement currency; payment records show their recorded currency.',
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
      if (payment.reference)
        text(`Reference: ${payment.reference}`, false, grey, thermal ? 7 : smallSheet ? 8 : 9);
      if (payment.capturedAt)
        text(
          `Captured: ${stamp(payment.capturedAt, zone)}`,
          false,
          grey,
          thermal ? 7 : smallSheet ? 8 : 9,
        );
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
      const bottom = Math.max(0, ends[index]! - footerSpace);
      sheet.translateContent(0, -bottom);
      sheet.setSize(width, height - bottom);
      // Close the translation before adding the footer to the resized roll.
      sheet.resetPosition();
    }
    if (index === document.getPageCount() - 1) {
      provenance.forEach((value, lineIndex) =>
        sheet.drawText(clean(value), {
          x: margin,
          y: 36 + (provenance.length - 1 - lineIndex) * 9,
          size: 7,
          font: regular,
          color: grey,
        }),
      );
      sheet.drawText('Thank you for choosing us.', {
        x: margin,
        y: 23,
        size: 7,
        font: regular,
        color: grey,
      });
    }
    sheet.drawText(
      `HotelQR · ${context.synthetic ? 'SAMPLE · ' : ''}${index + 1} / ${document.getPageCount()}`,
      { x: margin, y: 12, size: 7, font: regular, color: grey },
    );
  }
  return document.save({ useObjectStreams: true });
}
