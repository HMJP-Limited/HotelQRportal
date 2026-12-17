import { readFile } from 'node:fs/promises';
import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { receiptMoney, stamp } from '../order/receipt-pdf.js';
import { z } from 'zod';

export const stayAmounts = z
  .object({
    accommodation: z.number().int().min(0).max(2147483647),
    other: z.number().int().min(0).max(2147483647),
    paid: z.number().int().min(0).max(2147483647),
  })
  .strict();
export const stayStatement = stayAmounts.extend({
  currency: z.string().length(3),
  revision: z.number().int().positive(),
});

export async function buildFolioPdf(data: {
  hotel: string;
  zone: string;
  reference: string;
  rooms: string[];
  arrival: Date;
  departure?: Date | null;
  amounts: z.infer<typeof stayStatement>;
  charges: { date: Date; order: string; outlet: string; amount: number; currency: string }[];
}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all(
    ['400', '500'].map(async (weight) =>
      doc.embedFont(
        await readFile(new URL('../../assets/receipt/inter-' + weight + '.ttf', import.meta.url)),
      ),
    ),
  );
  const ink = rgb(0.07, 0.22, 0.18);
  doc.setTitle('Hotel guest folio');
  doc.setAuthor(data.hotel);
  let page: PDFPage,
    y = 0;
  const draw = (text: string, x: number, size = 10, strong = false) =>
    page.drawText(text.replace(/[\r\n]/g, ' '), {
      x,
      y,
      size,
      font: strong ? bold : regular,
      color: ink,
    });
  function next() {
    page = doc.addPage([595.28, 841.89]);
    y = 790;
    draw('HOTEL GUEST FOLIO', 40, 16, true);
    y -= 23;
    flow(data.hotel, 40, 504, 12);
    flow('Folio ' + data.reference, 40, 504);
    y -= 10;
  }
  function flow(value: string, x: number, width: number, size = 10) {
    let line = '';
    for (const c of value) {
      if (regular!.widthOfTextAtSize(line + c, size) > width) {
        draw(line, x, size);
        y -= size + 5;
        line = '';
        if (y < 52) next();
      }
      line += c;
    }
    if (line) {
      draw(line, x, size);
      y -= size + 5;
    }
  }
  const currency = data.amounts.currency;
  const row = (label: string, amount: number, strong = false) => {
    if (y < 65) next();
    const value = receiptMoney(String(amount), currency);
    draw(value, 554 - (strong ? bold! : regular!).widthOfTextAtSize(value, 10), 10, strong);
    flow(label, 40, 350);
    y -= 5;
  };
  next();
  flow('Rooms  ' + data.rooms.join(' → '), 40, 505);
  flow(
    'Arrival  ' +
      stamp(data.arrival, data.zone) +
      '     Departure  ' +
      (stamp(data.departure ?? undefined, data.zone) ?? 'In house'),
    40,
    505,
  );
  y -= 18;
  draw('Charges and payments', 40, 12, true);
  y -= 24;
  row('Accommodation', data.amounts.accommodation);
  if (data.amounts.other) row('Other stay charges', data.amounts.other);
  let total = data.amounts.accommodation + data.amounts.other;
  for (const c of data.charges) {
    if (c.currency !== currency) throw Error('Folio currency mismatch');
    row([stamp(c.date, data.zone), c.outlet, c.order].join(' · '), c.amount);
    total += c.amount;
  }
  if (y < 130) next();
  y -= 8;
  row('TOTAL', total, true);
  if (data.amounts.paid) row('Payments and deposits', -data.amounts.paid);
  const balance = total - data.amounts.paid;
  if (balance) row(balance > 0 ? 'Balance outstanding' : 'Credit', Math.abs(balance), true);
  else {
    draw('Paid', 40, 11, true);
    y -= 20;
  }
  y -= 12;
  draw('Thank you for choosing us.', 40, 10);
  return doc.save();
}
