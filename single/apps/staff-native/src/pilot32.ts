import { paymentNames, type Entry31 } from './pilot31';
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
type Station = { operator?: string; terminal?: string; hotel?: string; zone?: string };
function stamp(at: number, zone?: string) {
  return new Date(at).toLocaleString('en-GB', { timeZone: zone || 'Africa/Lagos' });
}
export function collectionLines(r: Entry31, currency: string, zone?: string) {
  const money = (v: number) => currency + ' ' + (v / 100).toFixed(2);
  if (
    !localMethod(r.method) ||
    !Number.isSafeInteger(r.amount) ||
    r.amount <= 0 ||
    !Number.isFinite(r.at)
  )
    throw Error('Review collection before printing');
  const cash = r.method === 'cash_on_delivery';
  if (
    cash
      ? r.tendered == null ||
        !Number.isSafeInteger(r.tendered) ||
        r.tendered < r.amount ||
        !!r.reference
      : !r.reference || r.tendered !== null
  )
    throw Error('Check provisional payment details');
  return [
    stamp(r.at, zone),
    ...(cash
      ? ['Tendered ' + money(r.tendered!), 'Change ' + money(r.tendered! - r.amount)]
      : [
          paymentNames[r.method] + ' pending verification',
          'Reference ending ' + r.reference!.slice(-4),
          'Not proof of payment',
        ]),
    'Provisional record • request final receipt after sync',
  ];
}
export function provisionalSlip(
  r: Entry31,
  number: string,
  site: Station,
  outlet: string,
  copy: boolean,
) {
  return [
    site.hotel,
    copy ? 'OFFLINE COPY' : 'OFFLINE • LOCAL ONLY',
    r.method === 'cash_on_delivery' ? 'CASH RECEIVED' : 'UNVERIFIED',
    outlet,
    site.terminal,
    site.operator,
    number,
    'TOTAL NGN ' + (r.amount / 100).toFixed(2),
    ...collectionLines(r, 'NGN', site.zone),
    r.id,
  ]
    .filter(Boolean)
    .map(String);
}
export function ticketLines(
  job: any,
  route: string,
  outlet: string,
  copy: boolean,
  site: Station = {},
  evidence?: Entry31,
) {
  const guest = route === 'receipt';
  const record = guest ? evidence : undefined;
  if (
    record &&
    (record.request !== job.id ||
      record.order != null ||
      record.amount !== job.body.expectedTotalMinor ||
      record.method !== job.body.payment.method ||
      job.currency !== 'NGN')
  )
    throw Error('Review the linked payment before printing');
  const price = (v: number) => job.currency + ' ' + (v / 100).toFixed(2);
  const items = job.lines?.filter((l: any) => guest || l.route === route);
  if (!items?.length || job.expired || job.problem)
    throw Error('Check the saved order before printing');
  return [
    site.hotel,
    copy ? 'OFFLINE COPY' : 'OFFLINE • LOCAL ONLY',
    guest
      ? record
        ? record.method === 'cash_on_delivery'
          ? 'GUEST CHECK • CASH RECEIVED'
          : 'GUEST CHECK • UNVERIFIED'
        : 'GUEST CHECK • UNPAID'
      : route === 'bar'
        ? 'BAR • CHECK FOR DUPLICATES'
        : 'KITCHEN • CHECK FOR DUPLICATES',
    outlet,
    job.label,
    'Local ' + job.id.slice(0, 8),
    'Record ID pending sync',
    site.terminal && 'Station ' + site.terminal,
    site.operator && 'Operator ' + site.operator,
    stamp(job.created, site.zone),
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
          ...(record
            ? collectionLines(record, job.currency, site.zone)
            : ['Provisional • not proof of payment']),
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
