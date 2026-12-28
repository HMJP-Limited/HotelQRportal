import { RECEIPT_PAPERS, receiptPrintWidthMm, type ReceiptPaper } from '@hotelqr/contracts';
export type StockSheet = {
  hotel: string;
  zone: string;
  outlet: { name: string; id: string };
  day: string;
  paper: ReceiptPaper;
  items: { name: string; sku: string; active: boolean }[];
};

export async function stockWorksheetPdf(data: StockSheet, paper: ReceiptPaper = data.paper) {
  if (!data.items.length) throw Error('No drinks are listed at this bar.');
  const { PDFDocument, StandardFonts, grayscale } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const media = RECEIPT_PAPERS[paper],
    roll = media.thermal,
    mm = 72 / 25.4;
  const w = media.widthMm * mm,
    h = media.heightMm ? media.heightMm * mm : 1050;
  const m = roll ? 8 : 28,
    width = receiptPrintWidthMm(paper) * mm - 2 * m;
  const size = roll ? 7.5 : 10,
    small = roll ? 6.5 : 8,
    step = size + 2;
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
  doc.setTitle(data.outlet.name + ' | Stock Taking Worksheet | ' + date);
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
      text(part, 0, y, pt, true);
      y += pt + 3;
    }
  }
  const line = (x: number, top: number, end: number, bottom: number) =>
    page.drawLine({
      start: { x: m + x, y: h - top },
      end: { x: m + end, y: h - bottom },
      thickness: 0.55,
      color: grayscale(roll ? 0 : 0.45),
    });
  function header() {
    y = m;
    heading(data.hotel, small);
    heading(data.outlet.name, roll ? 11 : 18);
    heading('STOCK TAKING WORKSHEET', roll ? 8 : 13);
    y += 4;
    heading('Sold on ' + date, size);
    heading('Printed ' + printed, small);
    y += 7;
    page.drawRectangle({ x: m, y: h - y - 20, width, height: 20, color: grayscale(0.14) });
    for (const [i, label] of ['PRODUCT', 'SOLD', 'COUNT'].entries()) {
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
  function footer() {
    y += 7;
    text('Counted by', 0, y, small, true);
    line(roll ? 42 : 58, y + small, width, y + small);
    y += roll ? 19 : 23;
    text('Checked by', 0, y, small, true);
    line(roll ? 42 : 58, y + small, width, y + small);
    y += roll ? 18 : 23;
  }
  header();
  const ends: number[] = [];
  for (const [index, item] of data.items.entries()) {
    const title = wrap(String(index + 1) + '. ' + item.name, product - 8, size);
    const codes = wrap(item.sku + (item.active ? '' : ' / Inactive'), product - 8, small);
    const height = Math.max(roll ? 35 : 30, title.length * step + codes.length * (small + 2) + 7);
    if (y + height + 80 > h - m) {
      footer();
      ends.push(y);
      page = doc.addPage([w, h]);
      header();
    }
    let t = y + 3;
    for (const part of title) {
      text(part, 4, t, size, true);
      t += step;
    }
    for (const code of codes) {
      text(code, 4, t, small);
      t += small + 2;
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
