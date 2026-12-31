import {
  RECEIPT_PAPERS,
  receiptPrintWidthMm,
  standardStyle,
  type PrintStyle,
  type ReceiptDesign,
  type ReceiptPaper,
} from '@hotelqr/contracts';
export type StockSheet = {
  hotel: string;
  style?: PrintStyle;
  design?: ReceiptDesign;
  logo?: string;
  contact?: string;
  operator?: string;
  margin?: number;
  zone: string;
  outlet: { name: string; id: string };
  day: string;
  paper: ReceiptPaper;
  items: { name: string; sku: string; active: boolean }[];
};

export type WorksheetKind = 'sales' | 'receipts';

export async function stockWorksheetPdf(
  data: StockSheet,
  paper: ReceiptPaper = data.paper,
  kind: WorksheetKind = 'sales',
) {
  const receipts = kind === 'receipts';
  const documentName = receipts ? 'Stock Taking Worksheet II' : 'Stock Taking Worksheet';
  const columns = receipts ? ['PRODUCT', 'OPENING', 'ADDED'] : ['PRODUCT', 'SOLD', 'COUNT'];
  if (!data.items.length) throw Error('No drinks are listed at this bar.');
  const { PDFDocument, StandardFonts, grayscale } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const style = data.style ?? standardStyle('count');
  const logo = style.logo && data.logo ? await doc.embedPng(data.logo).catch(() => null) : null;
  const media = RECEIPT_PAPERS[paper],
    roll = media.thermal,
    mm = 72 / 25.4;
  const w = media.widthMm * mm,
    h = media.heightMm ? media.heightMm * mm : 1050;
  const m = roll ? Math.max(2, Math.min(6, data.margin ?? 3)) * mm : w < 450 ? 24 : 40,
    width = receiptPrintWidthMm(paper) * mm - 2 * m;
  const size = (roll ? 8 : 10) + (style.font === 'large' ? 1 : 0),
    small = size - (roll ? 1.5 : 2),
    gap = { tight: 1, normal: 1.5, relaxed: 3 }[style.spacing],
    step = size + gap;
  const product = width * (roll ? 0.59 : 0.62),
    box = (width - product) / 2;
  const clean = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~]/g, ' ')
      .trim();
  const wrap = (s: string, max: number, pt: number) => {
    const lines: string[] = [];
    let line = '';
    for (const word of clean(s).split(/\s+/)) {
      if (line && bold.widthOfTextAtSize(line + ' ' + word, pt) > max) {
        lines.push(line);
        line = '';
      }
      if (line) line += ' ';
      for (const ch of word) {
        if (line && bold.widthOfTextAtSize(line + ch, pt) > max) {
          lines.push(line);
          line = '';
        }
        line += ch;
      }
    }
    if (line) lines.push(line);
    return lines;
  };
  const date = new Date(data.day + 'T12:00:00Z').toLocaleDateString('en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const printed = new Date().toLocaleString('en-GB', {
    timeZone: data.zone,
    dateStyle: 'short',
    timeStyle: 'short',
  });
  doc.setTitle(data.outlet.name + ' | ' + documentName + ' | ' + date);
  let page = doc.addPage([w, h]),
    y = m;
  const text = (value: string, x: number, top: number, pt = size, strong = false, white = false) =>
    page.drawText(clean(value), {
      x: m + x,
      y: h - top - pt,
      size: pt,
      font: strong ? bold : normal,
      color: grayscale(white ? 1 : 0),
    });
  function heading(value: string, pt: number) {
    for (const part of wrap(value, width, pt)) {
      text(part, (width - bold.widthOfTextAtSize(part, pt)) / 2, y, pt, true);
      y += pt + 3;
    }
  }
  const line = (x: number, top: number, end: number, bottom: number, thickness = 0.55) =>
    page.drawLine({
      start: { x: m + x, y: h - top },
      end: { x: m + end, y: h - bottom },
      thickness,
      color: grayscale(roll ? 0 : 0.45),
    });
  function pair(label: string, value: string) {
    const reserve = normal.widthOfTextAtSize(label, small) + 7;
    text(label, 0, y, small);
    for (const part of wrap(value, width - reserve, small)) {
      text(part, width - bold.widthOfTextAtSize(part, small), y, small, true);
      y += small + 4;
    }
  }
  function header() {
    y = m;
    if (logo) {
      const dims = logo.scaleToFit(Math.min(width, roll ? 152 : 200), roll ? 46 : 62);
      page.drawImage(logo, { x: m + (width - dims.width) / 2, y: h - y - dims.height, ...dims });
      y += dims.height + 5;
    } else heading(data.hotel, roll ? size + 1 : 14);
    if (style.contact && data.contact) heading(data.contact, small);
    y += 5;
    line(0, y, width, y, 1);
    y += 10;
    const title = receipts ? 'STOCK TAKING WORKSHEET II' : 'STOCK TAKING WORKSHEET';
    const pt = Math.min(
      roll ? (paper === '58mm' ? 10 : 12) : paper === 'a5' ? 14 : 17,
      (width - 1) / bold.widthOfTextAtSize(title, 1),
    );
    const design = data.design ?? 'classic';
    const side = (width - bold.widthOfTextAtSize(title, pt)) / 2 - 7;
    if (side > 8 && design !== 'minimal') {
      const len = design === 'classic' ? Math.min(24, side) : side;
      const top = y + pt * 0.64;
      for (const start of [side - len, width - side]) {
        line(start, top, start + len, top, design === 'signature' ? 1.5 : 0.65);
        if (design === 'heritage') line(start, top + 2.5, start + len, top + 2.5, 0.45);
      }
    }
    heading(title, pt);
    y += 4;
    const badge = 'Internal',
      bw = bold.widthOfTextAtSize(badge, small) + 13;
    const ref = receipts ? 'Stock received' : 'Stock count',
      rw = bold.widthOfTextAtSize(ref, small);
    const grouped = design !== 'signature' && design !== 'ledger';
    const left = grouped ? (width - rw - bw - 9) / 2 : 0;
    const bx = grouped ? left + rw + 9 : width - bw;
    text(ref, left, y + 2, small, true);
    page.drawRectangle({
      x: m + bx,
      y: h - y - small - 7,
      width: bw,
      height: small + 7,
      borderColor: grayscale(0),
      borderWidth: 0.75,
    });
    text(badge, bx + 6.5, y + 2, small, true);
    y += small + 17;
    if (!grouped) {
      line(0, y, width, y);
      y += 6;
    }
    if (style.staff && data.operator) pair('Staff', data.operator.toUpperCase());
    pair('Outlet', data.outlet.name);
    pair(receipts ? 'Stock date' : 'Sold on', date);
    pair('Printed', printed);
    y += 7;
    page.drawRectangle({ x: m, y: h - y - 20, width, height: 20, color: grayscale(0.14) });
    for (const [i, label] of columns.entries()) {
      const pt = Math.min(small, (box - 3) / bold.widthOfTextAtSize(label, 1));
      text(
        label,
        i ? product + (i - 0.5) * box - bold.widthOfTextAtSize(label, pt) / 2 : 4,
        y + 5,
        pt,
        true,
        true,
      );
    }
    y += 20;
  }
  const footerLines = wrap(style.footer, width, small);
  const footerHeight = 7 + (roll ? 37 : 46) + footerLines.length * (small + 3) + small + 5;
  function footer() {
    y += 7;
    const labelWidth = bold.widthOfTextAtSize('Checked by', small) + 5;
    text('Counted by', 0, y, small, true);
    line(labelWidth, y + small, width, y + small);
    y += roll ? 19 : 23;
    text('Checked by', 0, y, small, true);
    line(labelWidth, y + small, width, y + small);
    y += roll ? 18 : 23;
    for (const part of footerLines) {
      text(part, 0, y, small);
      y += small + 3;
    }
  }
  header();
  const ends: number[] = [];
  for (const [index, item] of data.items.entries()) {
    const title = wrap(String(index + 1) + '. ' + item.name, product - 8, size);
    const codes = wrap(item.sku + (item.active ? '' : ' / Inactive'), product - 8, small);
    const codeX = product - 4 - normal.widthOfTextAtSize(codes[0] ?? '', small);
    const inline =
      !roll &&
      codes.length === 1 &&
      title.length === 1 &&
      bold.widthOfTextAtSize(title[0]!, size) + 12 <= codeX;
    const height = title.length * step + (inline ? 0 : codes.length * (small + gap) + 1) + 2 * gap;
    if (y + height + footerHeight > h - m) {
      footer();
      ends.push(y);
      page = doc.addPage([w, h]);
      header();
    }
    let t = y + gap;
    for (const part of title) {
      text(part, 4, t, size, true);
      t += step;
    }
    for (const code of codes) {
      text(code, inline ? codeX : 4, inline ? y + gap + size - small : t, small);
      t += small + gap;
    }
    for (const x of [0, product, product + box, width]) line(x, y, x, y + height);
    y += height;
    line(0, y, width, y);
  }
  footer();
  ends.push(y);
  doc.getPages().forEach((p, i) => {
    page = p;
    const end = ends[i]!;
    text(
      data.items.length + ' products  /  Page ' + (i + 1) + ' of ' + ends.length,
      0,
      end,
      small,
      true,
    );
    if (roll) {
      const height = end + small + m + 5;
      page.translateContent(0, height - h);
      page.setHeight(height);
    }
  });
  return (await doc.save()).slice().buffer;
}
