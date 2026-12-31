import { CurrencyCodeSchema } from '@hotelqr/contracts';
import { useState } from 'react';
import type { Templates } from './print-template.js';
import { storedTemplates } from './template-cache.js';
import { pos } from './bridge.js';
import type { Entry } from '../lib/order-outbox.js';

export function offlineNumber(entry: Pick<Entry, 'body'>) {
  return 'L-' + entry.body.requestId.slice(0, 8).toUpperCase();
}
export async function localTicket(
  row: Entry,
  kitchen: boolean,
  template: Templates,
  record?: import('./offline-ledger.js').Evidence,
) {
  if (!row.ticket) throw Error('Missing order details');
  const { lines, quote, operator, terminal } = row.ticket;
  if (
    record &&
    (record.request !== row.body.requestId ||
      record.amount !== Number(quote.total) ||
      record.method !== row.body.payment?.method)
  )
    throw Error('Check the linked payment');
  const { renderLocal } = await import('./print-template.js');
  const badge = !record ? 'Unpaid' : record.reference ? 'Unverified' : 'Cash received';
  const amount = (n: number) => row.currency + ' ' + (n / 100).toFixed(2);
  const data = await renderLocal(
    template,
    { id: row.body.outletId, propertyId: template.propertyId, nameI18n: { en: row.destination } },
    operator,
    {
      kind: kitchen ? 'kot' : 'check',
      number: offlineNumber(row),
      badge,
      at: new Date(row.at),
      paidAt: record?.tendered != null ? new Date(record.at) : undefined,
      paymentStatus: record ? 'Pending verification' : 'Not paid',
      notices: ['OFFLINE / ' + badge.toUpperCase(), 'Record ID: pending sync', terminal],
      items: lines.map((l) => ({
        name: l.name,
        qty: l.quantity,
        notes: l.notes ?? undefined,
        options: l.options ? [l.options] : [],
        price: kitchen ? undefined : l.unitPriceMinor,
      })),
      currency: CurrencyCodeSchema.parse(row.currency),
      totals: kitchen ? undefined : { ...quote, gratuity: null },
      lines: kitchen
        ? ['Check against the synced ticket before preparing again.']
        : [
            ...(record
              ? [
                  new Date(record.at).toLocaleString('en-GB', { timeZone: template.zone }),
                  ...(record.tendered != null
                    ? [
                        'Tendered ' + amount(record.tendered),
                        'Change ' + amount(record.tendered - record.amount),
                      ]
                    : [
                        (record.method === 'manual_pos' ? 'POS' : 'Transfer') +
                          ' pending verification. Not proof of payment.',
                      ]),
                ]
              : []),
            'Provisional • request final receipt after sync',
          ],
    },
  );
  return data.slice().buffer as ArrayBuffer;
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
      const template = storedTemplates(user, row.body.outletId);
      const pdf = await localTicket(row, kitchen, template, entry);
      const paper = template.documents.find((d) => d.kind === (kitchen ? 'kot' : 'check'))!.paper;
      const ref = 'LOCAL-' + row.body.requestId + (kitchen ? '-KOT' : '-CHECK') + '-' + paper;
      notify(
        (await pos!.print(pdf, ref, row.body.outletId, user, undefined, template.zone, {
          kind: kitchen ? 'kot' : 'check',
          rules: template.rules ?? [],
          embedded: template.documents.find((d) => d.kind === (kitchen ? 'kot' : 'check'))?.copies,
        })) ?? 'Check the print queue.',
      );
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Reconnect')) notify(e.message);
      else notify('Print not confirmed. Check the printer before retrying. The order is saved.');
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
