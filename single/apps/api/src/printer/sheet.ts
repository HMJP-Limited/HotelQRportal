import { readFile } from 'node:fs/promises';
import { PDFDocument, rgb, type PDFPage, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import sharp from 'sharp';
import {
  PRINT_CATALOGUE,
  RECEIPT_PAPERS,
  receiptPrintWidthMm,
  ReceiptPaperSchema,
  type PrintKind,
  type PrintStyle,
} from '@hotelqr/contracts';
import type { PrismaClient } from '@prisma/client';
import { receiptHeader, storedBrand } from '../common/hotel-identity.js';

export async function letterhead(db: Pick<PrismaClient, 'property'>, id: string) {
  const p = await db.property.findUniqueOrThrow({
    where: { id },
    select: {
      name: true,
      branding: true,
      receiptPrintPaper: true,
      receiptPrintMarginMm: true,
      timeZone: true,
      baseCurrency: true,
      brandAssets: { where: { kind: 'logo' }, select: { data: true }, take: 1 },
    },
  });
  const hotel = storedBrand(p).identity;
  const h = receiptHeader(p.branding, hotel);
  return {
    hotel: hotel.displayName,
    zone: p.timeZone,
    logo: p.brandAssets[0]?.data,
    contact: [h.address, h.phone, h.email, h.website].filter(Boolean).join(' · '),
    margin: p.receiptPrintMarginMm,
    paper: ReceiptPaperSchema.parse(p.receiptPrintPaper),
    currency: p.baseCurrency,
  };
}
export type Head = Partial<Awaited<ReturnType<typeof letterhead>>> & { hotel: string };
export type SheetRow = [string, string?, ('heading' | 'total' | 'note' | 'signature')?];
export async function sheet(
  head: Head,
  kind: PrintKind,
  style: PrintStyle,
  reference: string,
  rows: SheetRow[],
  sample = false,
  customTitle?: string,
) {
  const format = style.paper ?? head.paper ?? 'a4',
    paper = RECEIPT_PAPERS[format],
    roll = paper.thermal;
  const mm = 72 / 25.4,
    W = receiptPrintWidthMm(format) * mm,
    H = paper.heightMm ? paper.heightMm * mm : 1440;
  const m = roll ? Math.max(2, Math.min(6, head.margin ?? 3)) * mm : W < 450 ? 24 : 40,
    w = W - 2 * m;
  const size = (roll ? 8 : 10) + (style.font === 'large' ? 1 : 0),
    lh = size * { normal: 1.55, relaxed: 1.9, tight: 1.32 }[style.spacing];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = async (weight: string) =>
    doc.embedFont(
      await readFile(new URL('../../assets/receipt/inter-' + weight + '.ttf', import.meta.url)),
      { subset: false },
    );
  const regular = await font('400'),
    bold = await font('500');
  const ink = roll ? rgb(0, 0, 0) : rgb(0.06, 0.21, 0.17),
    rule = roll ? rgb(0.25, 0.25, 0.25) : rgb(0.65, 0.75, 0.7);
  const title = (customTitle ?? PRINT_CATALOGUE[kind]).toUpperCase();
  doc.setTitle(title);
  doc.setAuthor(head.hotel);
  let page!: PDFPage,
    y = 0;
  function finish() {
    if (!page) return;
    if (roll) {
      const shift = Math.max(0, y - m - lh);
      page.translateContent(0, -shift);
      page.setSize(W, H - shift);
    } else
      page.drawText(String(doc.getPageCount()), {
        x: W - m - 20,
        y: m / 2,
        font: regular,
        size: 9,
        color: ink,
      });
  }
  function wrap(value: string, max: number, f: PDFFont, s: number) {
    const lines: string[] = [];
    let line = '';
    for (const c of value.replace(/\s+/g, ' ')) {
      if (f.widthOfTextAtSize(line + c, s) > max) {
        const cut = line.lastIndexOf(' ');
        if (cut > line.length * 0.45) {
          lines.push(line.slice(0, cut));
          line = line.slice(cut + 1);
        } else {
          lines.push(line);
          line = '';
        }
      }
      line = (line + c).trimStart();
    }
    if (line) lines.push(line);
    return lines;
  }
  function draw(text: string, x: number, font = regular, s = size) {
    page.drawText(text, { x, y, font, size: s, color: ink });
  }
  function center(text: string, font = bold, s = size) {
    for (const l of wrap(text, w, font, s)) {
      ensure(lh);
      draw(l, (W - font.widthOfTextAtSize(l, s)) / 2, font, s);
      y -= Math.max(lh, s * 1.35);
    }
  }
  function line() {
    page.drawLine({
      start: { x: m, y: y + size * 0.6 },
      end: { x: W - m, y: y + size * 0.6 },
      color: rule,
      thickness: 0.65,
    });
    y -= lh * 0.55;
  }
  function next() {
    finish();
    page = doc.addPage([W, H]);
    y = H - m - size;
    if (sample) center('SAMPLE · NOT VALID');
    if (doc.getPageCount() > 1) {
      center(title + ' · Continued');
      center(reference, regular);
      line();
    }
  }
  function ensure(space: number) {
    if (y < m + space) next();
  }
  next();
  if (style.logo && head.logo) {
    try {
      const img = await doc.embedPng(
        await sharp(head.logo, { limitInputPixels: 16000000 })
          .resize({ width: 700, withoutEnlargement: true })
          .png()
          .toBuffer(),
      );
      const d = img.scaleToFit(Math.min(180, w * 0.85), roll ? 44 : 62);
      page.drawImage(img, { x: (W - d.width) / 2, y: y - d.height, ...d });
      y -= d.height + lh;
    } catch {
      /* The printed name is always available. */
    }
  }
  center(head.hotel, bold, size + 2);
  if (style.contact && head.contact) center(head.contact, regular, size - 1);
  y -= lh * 0.7;
  line();
  center(title, bold, size + (roll ? 2 : 5));
  center(reference, regular);
  y -= lh * 0.25;
  line();
  for (const [label, value, mode] of rows) {
    if (!label && !value) continue;
    if (mode === 'signature') {
      const boxHeight = roll ? 30 : 42;
      const labels = wrap(label, w, bold, size);
      ensure(boxHeight + (labels.length + 1) * lh);
      for (const part of labels) {
        draw(part, m, bold);
        y -= lh;
      }
      page.drawRectangle({
        x: m,
        y: y - boxHeight,
        width: w,
        height: boxHeight,
        borderColor: ink,
        borderWidth: 0.65,
      });
      y -= boxHeight + lh;
      continue;
    }
    const heading = mode === 'heading',
      strong = heading || mode === 'total',
      f = strong ? bold : regular,
      s = mode === 'note' ? size - 1 : size;
    ensure((strong ? 3 : 1) * lh);
    if (strong) {
      y -= lh * 0.55;
      line();
    }
    const right = value ? wrap(value, w * 0.47, f, s) : [],
      left = wrap(label, right.length ? w * 0.49 : w, f, s);
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      ensure(lh);
      if (left[i]) draw(left[i]!, m, f, s);
      if (right[i]) draw(right[i]!, W - m - f.widthOfTextAtSize(right[i]!, s), f, s);
      y -= lh;
    }
    if (heading) y -= lh * 0.3;
  }
  if (style.footer) {
    ensure(lh * 2);
    y -= lh;
    center(style.footer, regular, size - 1);
  }
  finish();
  return doc.save();
}
