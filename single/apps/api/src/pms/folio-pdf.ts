import { sheet, type Head, type SheetRow } from '../printer/sheet.js';
import { standardStyle, type PrintStyle } from '@hotelqr/contracts';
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

export async function buildFolioPdf(
  data: {
    hotel: string;
    zone: string;
    reference: string;
    rooms: string[];
    arrival: Date;
    departure?: Date | null;
    amounts: z.infer<typeof stayStatement>;
    charges: {
      date: Date;
      order: string;
      dailyNumber?: string | null;
      outlet: string;
      amount: number;
      currency: string;
    }[];
  },
  head?: Head,
  style: PrintStyle = standardStyle('folio'),
  operator?: string,
  sample = false,
) {
  const { amounts, zone } = data;
  const money = (n: number) => receiptMoney(String(n), amounts.currency);
  const rows: SheetRow[] = [
    ['Stay details', data.departure ? 'Checked out' : 'In house', 'heading'],
    ['Rooms', data.rooms.join(' → ')],
    ['Arrival', stamp(data.arrival, zone) ?? ''],
    ['Departure', stamp(data.departure ?? undefined, zone) ?? 'In house'],
    ['Charges and payments', amounts.currency, 'heading'],
    ['Accommodation', money(amounts.accommodation)],
  ];
  if (amounts.other) rows.push(['Other stay charges', money(amounts.other)]);
  let total = amounts.accommodation + amounts.other;
  for (const c of data.charges) {
    if (c.currency !== amounts.currency) throw Error('Folio currency mismatch');
    rows.push(
      [c.order + ' · ' + c.outlet, money(c.amount)],
      [
        (c.dailyNumber ? 'Record ID: ' + c.dailyNumber + ' · ' : '') + (stamp(c.date, zone) ?? ''),
        undefined,
        'note',
      ],
    );
    total += c.amount;
  }
  rows.push(['TOTAL', money(total), 'total']);
  if (amounts.paid) rows.push(['Payments and deposits', money(-amounts.paid)]);
  const balance = total - amounts.paid;
  rows.push([
    balance > 0 ? 'Balance outstanding' : balance < 0 ? 'Credit' : 'Paid',
    money(Math.abs(balance)),
    'total',
  ]);
  if (style.staff && operator) rows.push(['Prepared by', operator.toUpperCase()]);
  return sheet(head ?? data, 'folio', style, 'Folio ' + data.reference, rows, sample);
}
