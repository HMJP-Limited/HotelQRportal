import { reportPrintDates } from '../../../api/src/reports/print-dates.js';
import { reportSections } from './breakfast-summary.js';
import { ReceiptPaperSchema, RECEIPT_PAPERS, receiptPrintWidthMm } from '@hotelqr/contracts';
import type { Board } from './breakfast.js';

type Counts = Record<
  | 'occupied'
  | 'vacant'
  | 'guests'
  | 'waiting'
  | 'pending'
  | 'ready'
  | 'requested'
  | 'served'
  | 'declined'
  | 'missed'
  | 'dineIn'
  | 'delivered'
  | 'deliveries'
  | 'units'
  | 'billed'
  | 'due',
  number
> &
  Partial<
    Record<
      | 'credits'
      | 'collected'
      | 'executiveMinor'
      | 'executiveOrders'
      | 'extraBreakfast'
      | 'extraProtein'
      | 'breakfastMinor'
      | 'proteinMinor'
      | 'deliveryMinor',
      number
    >
  >;
export type ExceptionsReport = Pick<Board, 'propertyName' | 'paper' | 'zone' | 'reportOutlet'> & {
  from: string;
  through: string;
  events: {
    day: string;
    room?: string;
    by: string;
    at: string;
    action: string;
    reason?: string;
    previous?: string;
    next?: string;
    positions?: number[];
  }[];
};
export type BreakfastPeriod = Pick<Board, 'propertyName' | 'paper' | 'zone' | 'reportOutlet'> & {
  from: string;
  through: string;
  calendarDays: number;
  financial?: boolean;
  totals: Counts & { automatic?: number; approved?: number; rejected?: number };
  days: (Counts & { day: string })[];
  meals: { name: string; count: number }[];
  methods: { method: string; billed: number; due: number }[];
};
export async function breakfastPdf(
  data: Board | ExceptionsReport | (BreakfastPeriod & { title: string }),
  staff: string,
) {
  const day = 'day' in data ? data.day : data.from + ' to ' + data.through;
  if ('rights' in data && !data.rights.reports)
    throw Error('Breakfast reports permission required.');
  if ('rights' in data) {
    const { documentPdf } = await import('./summary-document.js');
    return documentPdf(
      {
        breakfast: reportSections(data, staff).slice(1),
        day: data.day,
        reportId: data.reportId,
        property: data.propertyName,
        operator: staff,
        paper: data.paper,
        zone: data.zone,
        issued: new Date().toISOString(),
        style: data.style,
        logo: data.logo,
        design: data.design,
      },
      'main',
    );
  }
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const format = ReceiptPaperSchema.parse(data.paper);
  const stock = RECEIPT_PAPERS[format];
  const mm = 72 / 25.4,
    margin = stock.thermal ? 12 : 32;
  const height = stock.heightMm ? stock.heightMm * mm : 1050;
  const width = (stock.thermal ? receiptPrintWidthMm(format) : stock.widthMm) * mm - 2 * margin;
  const size = stock.thermal ? (format === '58mm' ? 7.5 : 8.5) : 11;
  let page = doc.addPage([stock.widthMm * mm, height]),
    y = margin;
  function finish() {
    if (!stock.thermal) return;
    const h = Math.min(height, y + margin);
    page.translateContent(0, h - height);
    page.setHeight(h);
  }
  function line(value: string, strong = false, center = false) {
    const font = strong ? bold : regular,
      pt = size + Number(center);
    const clean = value
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~·]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    let rest = clean;
    while (rest) {
      if (y + pt + 6 > height - margin) {
        finish();
        page = doc.addPage([stock.widthMm * mm, height]);
        y = margin;
        line('Breakfast · ' + day, true);
      }
      let n = Math.min(rest.length, Math.floor(width / (pt * 0.2)));
      while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), pt) > width) n--;
      if (n < rest.length && rest.lastIndexOf(' ', n) > 0) n = rest.lastIndexOf(' ', n);
      const text = rest.slice(0, n);
      page.drawText(text, {
        font,
        size: pt,
        x: margin + (center ? (width - font.widthOfTextAtSize(text, pt)) / 2 : 0),
        y: height - y - pt,
      });
      rest = rest.slice(n).trim();
      y += pt + 4;
    }
  }
  function section(label: string) {
    y += 6;
    if (y < height - margin - size - 6)
      page.drawLine({
        start: { x: margin, y: height - y },
        end: { x: margin + width, y: height - y },
        thickness: 0.7,
      });
    y += 5;
    line(label, true);
  }
  const [header, ...groups] = reportSections(data, staff);
  for (const row of header!.lines) line(row.text, row.strong, row.center);
  for (const [label, value] of reportPrintDates({
    zone: data.zone,
    day: data.from,
    through: data.through,
  }))
    line(label + ': ' + value);
  for (const group of groups) {
    if (group.title) section(group.title);
    for (const row of group.lines) line(row.text, row.strong, row.center);
  }
  finish();
  return (await doc.save()).buffer as ArrayBuffer;
}
