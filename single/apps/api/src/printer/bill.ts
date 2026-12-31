import { sheet, type Head, type SheetRow } from './sheet.js';
import { receiptMoney, stamp } from '../order/receipt-pdf.js';
import type { PrintStyle } from '@hotelqr/contracts';
type Round = {
  placedAt?: Date;
  paidAt?: Date | null;
  postedAt?: Date | null;
  clockState?: string;
  number: string;
  dailyNumber?: string | null;
  currency: string;
  lines: {
    name: string;
    quantity: number;
    unitMinor: number;
    amountMinor: number;
    modifiers: unknown[];
  }[];
  totalMinor: number;
  serviceChargeMinor: number;
  tipMinor: number | null;
  creditMinor: number;
  taxMinor: number;
  vat: string;
  dueMinor: number;
};
export function combined(
  head: Head,
  style: PrintStyle,
  table: string,
  opened: Date,
  rounds: Round[],
  staff: string,
  sample = false,
) {
  const rows: SheetRow[] = [
    ['Opened', stamp(opened, head.zone ?? 'UTC') ?? ''],
    ['Rounds', String(rounds.length)],
  ];
  if (style.staff) rows.push(['Staff', staff.toUpperCase()]);
  const currency = rounds[0]!.currency;
  const money = (n: number) => receiptMoney(String(n), currency);
  let total = 0,
    due = 0;
  for (const r of rounds) {
    if (r.currency !== currency) throw Error('Multiple bill currencies');
    rows.push([r.number, money(r.totalMinor), 'heading']);
    if (r.dailyNumber) rows.push(['Record ID: ' + r.dailyNumber]);
    rows.push(
      ['Order time', stamp(r.placedAt, head.zone ?? 'UTC') ?? 'Unavailable'],
      [
        'Paid time',
        r.paidAt
          ? (r.clockState === 'Partial' ? 'Partial · ' : '') + stamp(r.paidAt, head.zone ?? 'UTC')
          : r.postedAt
            ? 'Room posting'
            : r.clockState === 'Paid'
              ? 'Unavailable'
              : (r.clockState ?? 'Unavailable'),
      ],
    );
    let items = 0;
    for (const l of r.lines) {
      rows.push([l.quantity + ' × ' + l.name, money(l.amountMinor)]);
      items += l.amountMinor;
      if (l.quantity > 1) rows.push(['Each ' + money(l.unitMinor), undefined, 'note']);
      for (const opt of l.modifiers) rows.push(['+ ' + opt, undefined, 'note']);
    }
    const other = r.totalMinor + r.creditMinor - items - r.serviceChargeMinor - (r.tipMinor ?? 0);
    if (other) rows.push([other < 0 ? 'Discount' : 'Additional charges', money(other)]);
    if (r.serviceChargeMinor) rows.push(['Service charge', money(r.serviceChargeMinor)]);
    if (r.tipMinor) rows.push(['Tip', money(r.tipMinor)]);
    if (r.creditMinor) rows.push(['Credits', money(-r.creditMinor)]);
    if (r.taxMinor) rows.push([r.vat, money(r.taxMinor)]);
    total += r.totalMinor;
    due += r.dueMinor;
  }
  rows.push(['TOTAL', money(total), 'total']);
  if (total > due) rows.push(['Already settled', money(total - due)]);
  rows.push([due ? 'Balance outstanding' : 'Paid', money(due), 'total']);
  return sheet(head, 'combined', style, table, rows, sample);
}
