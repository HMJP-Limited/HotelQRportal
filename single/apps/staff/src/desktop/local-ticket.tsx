import { useState } from 'react';
import { pos } from './bridge.js';
import type { Entry } from '../lib/order-outbox.js';

export function offlineNumber(entry: Pick<Entry, 'body'>) {
  return 'L-' + entry.body.requestId.slice(0, 8).toUpperCase();
}
export async function localTicket(
  row: Entry,
  kitchen: boolean,
  record?: import('./offline-ledger.js').Evidence,
) {
  if (!row.ticket) throw Error('Missing order details');
  const { lines, quote, operator, hotel, terminal } = row.ticket;
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const amount = (minor: string | number) =>
    row.currency +
    ' ' +
    (Number(minor) / 100).toLocaleString('en-GB', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const rows: { text: string; size: number; heavy: boolean }[] = [];
  // Fit inside a 58 mm print head as well as the wider XP-80. Wrap long words too.
  function line(s: string, size = 9, heavy = false) {
    const font = heavy ? bold : regular;
    let text = '';
    for (const ch of s
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~·]/g, ' ')) {
      if (font.widthOfTextAtSize(text + ch, size) > 121) {
        const space = text.lastIndexOf(' ');
        const cut = space > 6 ? space : text.length;
        rows.push({ text: text.slice(0, cut), size, heavy });
        text = text.slice(cut).trimStart();
      }
      text += ch;
    }
    if (text.trim()) rows.push({ text: text.trim(), size, heavy });
  }
  line(hotel, 10, true);
  line(kitchen ? 'KITCHEN TICKET' : 'GUEST CHECK', 11, true);
  line(
    record
      ? record.reference
        ? 'OFFLINE / UNVERIFIED'
        : 'OFFLINE / CASH RECEIVED'
      : 'OFFLINE / UNPAID',
    10,
    true,
  );
  line(offlineNumber(row) + ' · ' + terminal, 9, true);
  line('Record ID: pending sync', 8, true);
  line(row.destination, 10, true);
  line(new Date(row.at).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' }), 8);
  line(operator.toUpperCase(), 8);
  for (const item of lines) {
    line(item.quantity + ' x ' + item.name, 10, true);
    if (item.options) line(item.options);
    if (item.notes) line('Note: ' + item.notes, 9, true);
    if (!kitchen) line(amount(item.unitPriceMinor * item.quantity));
  }
  if (!kitchen) {
    line('Subtotal ' + amount(quote.itemsSubtotal));
    if (Number(quote.serviceCharge)) line('Service ' + amount(quote.serviceCharge));
    if (Number(quote.ofWhichVat)) line('VAT incl. ' + amount(quote.ofWhichVat));
    line((record ? 'TOTAL ' : 'DUE ') + amount(quote.total), 10, true);
    if (record) {
      line(new Date(record.at).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' }));
      if (record.tendered != null) {
        line('Tendered ' + amount(record.tendered));
        line('Change ' + amount(record.tendered - record.amount));
      } else
        line(
          (record.method === 'manual_pos' ? 'POS' : 'Transfer') +
            ' pending verification. Not proof of payment.',
        );
      line('Provisional record. Request your final receipt after sync.', 8);
    } else line('Provisional check. Verify the total after sync. No payment recorded.', 8);
  } else line('Check this local number before preparing. Do not prepare twice.', 8, true);
  for (let start = 0; start < rows.length; start += 83) {
    const batch = rows.slice(start, start + 83);
    const height = rows.length > 83 ? 1280 : batch.length * 15 + 30;
    const page = doc.addPage([164, height]);
    if (start)
      page.drawText(offlineNumber(row) + ' continued', {
        x: 10,
        y: height - 13,
        font: bold,
        size: 9,
      });
    batch.forEach(({ text, size, heavy }, i) =>
      page.drawText(text, { x: 10, y: height - 25 - i * 15, size, font: heavy ? bold : regular }),
    );
  }
  return (await doc.save()).slice().buffer as ArrayBuffer;
}
export function LocalPrint({ row, user }: { row: Entry; user: string }) {
  const [pending, wait] = useState(false),
    [message, notify] = useState('');
  if (!row.ticket || !pos) return null;
  async function send(kitchen: boolean) {
    if (pending) return;
    wait(true);
    notify('Preparing ticket…');
    try {
      const { shifts } = await import('./offline-ledger.js');
      const entry = shifts(user)
        .flatMap((s) => s.entries)
        .find((e) => e.request === row.body.requestId);
      const pdf = await localTicket(row, kitchen, entry);
      const ref = 'LOCAL-' + row.body.requestId + (kitchen ? '-KOT' : '-CHECK') + '-58mm';
      notify(
        (await pos!.print(pdf, ref, row.body.outletId, user, undefined, 'Africa/Lagos')) ??
          'Check the print queue.',
      );
    } catch {
      notify('Print not confirmed. Check the printer before retrying. The order is saved.');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="independent-print">
      <button disabled={pending} onClick={() => void send(false)}>
        Print guest check
      </button>
      <button disabled={pending} onClick={() => void send(true)}>
        Print kitchen ticket
      </button>
      {message && <small role="status">{message}</small>}
    </div>
  );
}
