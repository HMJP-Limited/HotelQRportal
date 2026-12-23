import { paymentNames } from './pilot31';
export const pinWindow = 12 * 3600000;
export function canUnlock(at: number, last: number, failures: number, now: number) {
  return (
    [at, last, failures, now].every(Number.isSafeInteger) &&
    failures >= 0 &&
    failures < 5 &&
    at <= last &&
    last <= now &&
    now - at < pinWindow
  );
}
export function localMethod(method?: string) {
  return ['cash_on_delivery', 'manual_transfer', 'manual_pos'].includes(method ?? '');
}
export function ticketLines(job: any, route: string, outlet: string, copy: boolean) {
  const guest = route === 'receipt';
  const price = (v: number) => job.currency + ' ' + (v / 100).toFixed(2);
  const items = job.lines?.filter((l: any) => guest || l.route === route);
  if (!items?.length || job.expired || job.problem)
    throw Error('Check the saved order before printing');
  return [
    copy ? 'OFFLINE COPY' : 'OFFLINE • LOCAL ONLY',
    guest
      ? 'GUEST CHECK • UNPAID'
      : route === 'bar'
        ? 'BAR • CHECK FOR DUPLICATES'
        : 'KITCHEN • CHECK FOR DUPLICATES',
    outlet,
    job.label,
    'Local ' + job.id.slice(0, 8),
    new Date(job.created).toLocaleString(),
    ...items.flatMap((l: any) => [
      l.entry.quantity + ' × ' + l.name,
      l.options,
      l.entry.notes,
      !guest && l.allergens?.length ? 'Allergens: ' + l.allergens.join(', ') : '',
      guest ? price(l.entry.quantity * l.entry.unitPriceMinor) : '',
    ]),
    ...(guest
      ? [
          'Subtotal ' +
            price(
              items.reduce((n: number, l: any) => n + l.entry.quantity * l.entry.unitPriceMinor, 0),
            ),
          'VAT included ' + price(job.totals.ofWhichVat),
          'Service charge ' + price(job.totals.serviceCharge),
          'TOTAL ' + price(job.body.expectedTotalMinor),
          paymentNames[job.body.payment.method],
          'Provisional • not proof of payment',
        ]
      : ['Check against the synced ticket before preparing again.']),
    job.id,
  ]
    .filter(Boolean)
    .map(String);
}
export function htmlSlip(lines: string[], width: number) {
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{margin:0;size:' +
    width +
    'pt 640pt}body{margin:9pt;font: bold 10pt/1.3 sans-serif;overflow-wrap:anywhere;white-space:pre-wrap}div{break-inside:avoid}</style></head><body>' +
    lines.map((t) => '<div dir="auto">' + escape(String(t)) + '</div>').join('') +
    '</body></html>'
  );
}
