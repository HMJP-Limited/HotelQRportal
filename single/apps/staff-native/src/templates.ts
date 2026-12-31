import type { Local } from '../../staff/src/desktop/print-template';
import { renderLocal } from '../../staff/src/desktop/print-template';
import { fromByteArray } from 'base64-js';
export { templateFor, type Templates } from '../../staff/src/desktop/print-template';
import { type Entry31, type SplitTicket, paymentNames } from './pilot31';
import { collectionLines, ticketLines } from './pilot32';
import { type Archive, archiveLines, billNumber } from './finance34';

export function preparation(t: SplitTicket, copy: boolean): Local {
  return {
    kind: t.section === 'food' ? 'kot' : 'bot',
    number: t.number,
    dailyNumber: t.dailyNumber,
    at: t.placedAt,
    paidAt: t.paidAt,
    paymentStatus: t.postedAt
      ? 'Room posting'
      : t.clockState === 'Paid'
        ? 'Unavailable'
        : t.clockState,
    destination: t.location,
    copy,
    badge: t.change,
    notices: [
      t.change + ' / v' + t.revision,
      'From ' + t.origin,
      ...(t.delta?.length
        ? ['CHANGES', ...t.delta, ...(t.lines.length ? ['CURRENT TOTAL ITEMS'] : [])]
        : []),
    ],
    items: t.lines,
    lines: [],
  };
}

export function savedOrder(
  job: any,
  route: string,
  copy: boolean,
  station: string,
  evidence?: Entry31,
  zone?: string,
): Local {
  const guest = route === 'receipt';
  const record = guest ? evidence : undefined;
  // Reuse the same link, payment, expiry and route checks as the offline queue.
  ticketLines(job, route, '', copy, { zone }, record);
  const items = job.lines
    .filter((l: any) => guest || l.route === route)
    .map((l: any) => ({
      qty: l.entry.quantity,
      name: l.name,
      price: guest ? l.entry.unitPriceMinor : undefined,
      options: l.options ? [l.options] : [],
      notes: l.entry.notes,
      allergens: l.allergens,
    }));
  return {
    kind: guest ? 'check' : route === 'bar' ? 'bot' : 'kot',
    number: 'Local ' + job.id.slice(0, 8),
    at: new Date(job.created),
    copy,
    destination: job.label,
    badge: !record
      ? 'Unpaid'
      : record.method === 'cash_on_delivery'
        ? 'Cash received'
        : 'Unverified',
    notices: [
      'OFFLINE • LOCAL ONLY',
      'Record ID pending sync',
      'Station ' + station,
      ...(!guest ? ['CHECK FOR DUPLICATES'] : []),
    ],
    items,
    currency: job.currency,
    totals: guest
      ? {
          itemsSubtotal: String(items.reduce((n: number, i: any) => n + i.qty * i.price, 0)),
          serviceCharge: String(job.totals.serviceCharge),
          ofWhichVat: String(job.totals.ofWhichVat),
          gratuity: job.totals.gratuity == null ? null : String(job.totals.gratuity),
          total: String(job.body.expectedTotalMinor),
        }
      : undefined,
    lines: [
      ...(guest
        ? [
            paymentNames[job.body.payment.method as Entry31['method']],
            ...(record
              ? collectionLines(record, job.currency, zone)
              : ['Provisional • not proof of payment']),
          ]
        : ['Check against the synced ticket before preparing again.']),
      job.id,
    ],
  };
}
export function collection(
  e: Entry31,
  number: string,
  copy: boolean,
  terminal: string,
  zone: string,
): Local {
  return {
    kind: 'sales',
    title: 'Local collection',
    number,
    copy,
    at: new Date(e.at),
    badge: e.method === 'cash_on_delivery' ? 'Cash received' : 'Unverified',
    notices: ['OFFLINE • LOCAL ONLY', 'Station ' + terminal],
    lines: ['TOTAL NGN ' + (e.amount / 100).toFixed(2), ...collectionLines(e, 'NGN', zone), e.id],
  };
}
export function archive(a: Archive, id: string, shift: string): Local {
  const lines = archiveLines(
    { ...a, site: { ...a.site, hotel: undefined, operator: undefined } },
    id,
    '',
    shift,
  );
  const e = a.entries.find((entry) => entry.id === id)!;
  return {
    kind: 'sales',
    title: 'Collection',
    badge: 'Archived',
    copy: true,
    number: billNumber(a, e),
    at: new Date(e.at),
    staff: a.site?.operator || '',
    notices: [lines[0]!],
    lines: lines.slice(1),
  };
}
export function summary(lines: string[]): Local {
  return {
    kind: 'summary',
    title: 'Summary',
    number: 'Station report',
    badge: 'Internal',
    notices: [],
    lines,
  };
}

export async function localPdf(...args: Parameters<typeof renderLocal>) {
  return 'data:application/pdf;base64,' + fromByteArray(await renderLocal(...args));
}
