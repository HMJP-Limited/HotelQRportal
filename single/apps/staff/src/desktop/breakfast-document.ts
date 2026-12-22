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
>;
export type BreakfastPeriod = Pick<Board, 'propertyName' | 'paper' | 'zone' | 'reportOutlet'> & {
  from: string;
  through: string;
  calendarDays: number;
  totals: Counts;
  days: (Counts & { day: string })[];
  meals: { name: string; count: number }[];
  methods: { method: string; billed: number; due: number }[];
};
export async function breakfastPdf(
  data: Board | (BreakfastPeriod & { title: string }),
  staff: string,
) {
  const day = 'day' in data ? data.day : data.from + ' to ' + data.through;
  if ('rights' in data && !data.rights.reports)
    throw Error('Breakfast reports permission required.');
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
  const money = (v: number) =>
    (v / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if ('totals' in data) {
    const t = data.totals;
    line(data.propertyName, true, true);
    line(data.title.toUpperCase() + ' BREAKFAST SUMMARY', true, true);
    line(day + ' · ' + data.zone, false, true);
    line('Prepared by ' + staff + ' · Internal use only');
    section('SERVICE TOTALS');
    line(data.days.length + ' of ' + data.calendarDays + ' days with records');
    line(t.occupied + ' occupied room-days · ' + t.vacant + ' vacant room-days');
    line(t.guests + ' guest entries · ' + t.served + ' served', true);
    line(t.dineIn + ' dine-in · ' + t.delivered + ' served in room');
    line(t.declined + ' declined · ' + t.missed + ' no-show');
    line(t.waiting + ' waiting · ' + t.pending + ' pending approval');
    line(t.requested + ' requested · ' + t.ready + ' ready');
    section('MEALS SERVED');
    if (!data.meals.length) line('No meals served');
    for (const m of data.meals) line(m.count + ' x ' + m.name);
    section('DELIVERY CHARGES · NGN');
    line(t.deliveries + ' bills · ' + t.units + ' charge units');
    for (const m of data.methods)
      line(
        (m.method === 'manual_pos'
          ? 'POS'
          : m.method === 'manual_transfer'
            ? 'Transfer'
            : m.method) +
          ' · billed ' +
          money(m.billed) +
          ' · due ' +
          money(m.due),
      );
    line('Billed · ' + money(t.billed), true);
    line('Current balance due · ' + money(t.due), true);
    if (data.days.length) {
      section('DAILY BREAKDOWN');
      for (const d of data.days) {
        line(d.day + ' · ' + d.served + ' of ' + d.guests + ' served', true);
        line(
          d.dineIn +
            ' dine-in · ' +
            d.delivered +
            ' in room · ' +
            d.declined +
            ' declined · ' +
            d.missed +
            ' no-show',
        );
        if (d.billed) line('Billed ' + money(d.billed) + ' · due ' + money(d.due));
      }
    }
    line('Only recorded rooms are counted. Missing days are not counted as no-shows.');
    finish();
    return (await doc.save()).buffer as ArrayBuffer;
  }
  const people = data.rooms.flatMap((r) => r.people ?? []);
  const occupied = data.rooms.filter((r) => r.people?.length);
  const bills = data.bills.filter((b) => !['voided', 'expired', 'cancelled'].includes(b.status));
  line(data.propertyName, true, true);
  line('BREAKFAST SUMMARY', true, true);
  line(data.day + ' · ' + data.zone, false, true);
  line('Prepared by ' + staff);
  line('Internal use only');
  section('ROOMS & SERVICE');
  line(
    occupied.length +
      ' occupied · ' +
      data.rooms.filter((r) => r.people?.length === 0).length +
      ' vacant · ' +
      data.rooms.filter((r) => !r.people).length +
      ' unconfirmed',
  );
  line(
    people.length +
      ' guests · ' +
      people.filter((p) => p.status === 'served' && p.mode === 'restaurant').length +
      ' dine-in · ' +
      people.filter((p) => p.status === 'served' && p.mode === 'delivery').length +
      ' served in room',
  );
  for (const [key, name] of Object.entries({
    waiting: 'Waiting',
    pending: 'Pending approval',
    requested: 'Requested',
    ready: 'Ready',
    served: 'Served',
    declined: 'Declined',
    missed: 'No-show',
  })) {
    const n = people.filter((p) => p.status === key).length;
    if (n) line(name + ' · ' + n);
  }
  section('MEALS SERVED');
  const meals = new Map<string, number>();
  for (const p of people)
    if (p.status === 'served') {
      const name = p.meal || 'Unspecified';
      meals.set(name, (meals.get(name) ?? 0) + 1);
    }
  if (!meals.size) line('No meals served');
  for (const [meal, n] of meals) line(n + ' x ' + meal);
  section('DELIVERY CHARGES · NGN');
  line(
    bills.length + ' deliveries · ' + bills.reduce((s, b) => s + b.quantity, 0) + ' charge units',
  );
  for (const method of new Set(bills.map((b) => b.method))) {
    const rows = bills.filter((b) => b.method === method);
    line(
      (method === 'manual_pos' ? 'POS' : method === 'manual_transfer' ? 'Transfer' : method) +
        ' · ' +
        money(rows.reduce((s, b) => s + b.total, 0)) +
        ' billed',
    );
  }
  line('Billed · ' + money(bills.reduce((s, b) => s + b.total, 0)), true);
  line('Balance due · ' + money(bills.reduce((s, b) => s + b.due, 0)), true);
  section('ROOM REGISTER');
  for (const r of occupied) {
    line('Room ' + r.number + (r.changed ? ' · Check stay' : ''), true);
    for (const p of r.people ?? [])
      line(
        [p.guest, p.status === 'missed' ? 'no-show' : p.status, p.mode, p.meal]
          .filter(Boolean)
          .join(' · '),
      );
    for (const b of data.bills.filter((b) => r.people?.some((p) => p.orderId === b.id))) {
      line(
        b.number +
          ' · ' +
          (bills.includes(b)
            ? b.quantity + ' units · ' + money(b.total) + ' · due ' + money(b.due)
            : b.status),
      );
    }
  }
  const pending = data.rooms.filter((r) => !r.people).map((r) => r.number);
  if (pending.length) {
    section('UNCONFIRMED ROOMS');
    line(pending.join(', '));
  }
  finish();
  return (await doc.save()).buffer as ArrayBuffer;
}
