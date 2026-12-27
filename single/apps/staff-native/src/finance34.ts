import { paymentNames, shiftDate, type Entry31 } from './pilot31';
import { collectionLines } from './pilot32';

export type Batch = {
  id: string;
  date: string;
  entries: Entry31[];
  closed?: number;
  counted?: number;
  baseline: number;
  opening: number;
};
export type Archive = {
  date: string;
  entries: Entry31[];
  expected: number;
  result?: {
    posted?: { id: string; number?: string }[];
    rejected?: { id: string }[];
    counted?: number;
    variance?: number;
  };
  numbers?: Record<string, string>;
  site?: { hotel?: string; operator?: string; terminal?: string; zone?: string };
};
export function paymentState(a: Archive, e: Entry31) {
  if (a.result?.rejected?.some((r) => r.id === e.id)) return 'Rejected';
  if (a.result?.posted?.some((r) => r.id === e.id)) return 'Posted';
  if (a.result) return 'Finance review';
  return e.reference ? 'Unverified' : 'Local cash';
}
export function billNumber(a: Archive, e: Entry31) {
  return (
    a.result?.posted?.find((r) => r.id === e.id)?.number ||
    a.numbers?.[e.id] ||
    (e.request ? 'Local ' + e.request.slice(0, 8) : e.order) ||
    e.id
  );
}
const amt = (n: number) => 'NGN ' + (n / 100).toFixed(2);
export function archiveLines(a: Archive, id: string, outlet: string, batchId: string) {
  const matches = a.entries.filter((e) => e.id === id);
  if (matches.length !== 1) throw Error('Check the archived shift');
  const e = matches[0]!,
    site = a.site,
    details = collectionLines(e, 'NGN', site?.zone);
  return [
    'ARCHIVED COLLECTION • COPY',
    site?.hotel,
    outlet,
    site?.operator,
    site?.terminal,
    a.date,
    'Shift ' + batchId,
    billNumber(a, e),
    details[0],
    paymentNames[e.method] + ' · ' + paymentState(a, e),
    amt(e.amount),
    ...(e.reference ? ['Reference ending ' + e.reference.slice(-4)] : details.slice(1, 3)),
    'Record only · Not proof of payment',
  ]
    .filter(Boolean)
    .map(String);
}
type Order = {
  id: string;
  at: number;
  amount: number;
  number?: string;
  state: string;
  currency: string;
  location?: string;
  vat?: number;
  service?: number;
};
export const variants = [
  'Full report',
  'Summary only',
  'Orders only',
  'Payments only',
  'Pending payments',
] as const;
export function dayLines(
  date: string,
  zone: string,
  history: Archive[],
  orders: Order[],
  variant: string,
) {
  const rows = orders.filter(
    (r) => r.currency === 'NGN' && r.state !== 'Discarded' && shiftDate(r.at, zone) === date,
  );
  const records = history
    .filter((a) => a.date === date)
    .flatMap((a) =>
      a.entries.map((e) => ({ e, a, state: paymentState(a, e), number: billNumber(a, e) })),
    );
  const pending = (s: string) => s === 'Unverified' || s === 'Finance review';
  const total = (fn: (e: Entry31, s: string) => boolean) =>
    records.reduce((n, r) => n + (fn(r.e, r.state) ? r.e.amount : 0), 0);
  const verified = (method: string) => total((e, s) => e.method === method && s === 'Posted');
  const cash = total((e, s) => !e.reference && (s === 'Posted' || s === 'Local cash'));
  const pos = verified('manual_pos'),
    transfer = verified('manual_transfer');
  const due = rows.filter(
    (r) =>
      !records.some(
        ({ e, state, number }) =>
          (e.request === r.id || (!!r.number && number === r.number)) &&
          ['Posted', 'Local cash'].includes(state),
      ),
  );
  const sum = (key: 'vat' | 'service' | 'amount') => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
  return [
    'OFFLINE ACTIVITY · NGN',
    date,
    variant,
    'Local records only · Not a final receipt',
    'Orders ' + rows.length + ' · Sales ' + amt(sum('amount')),
    ...(rows.every((r) => r.vat != null && r.service != null)
      ? ['VAT included ' + amt(sum('vat')), 'Service charge ' + amt(sum('service'))]
      : ['Tax breakdown unavailable for older records']),
    'Cash incl. local ' + amt(cash),
    'POS verified ' + amt(pos),
    'Transfer verified ' + amt(transfer),
    'Net collections ' + amt(cash + pos + transfer),
    'Pending verification ' + amt(total((_, s) => pending(s))),
    'Rejected ' + amt(total((_, s) => s === 'Rejected')),
    'No confirmed local collection ' + amt(due.reduce((n, r) => n + r.amount, 0)),
    ...(variant === variants[0] || variant === variants[2] || variant === variants[4]
      ? [
          'Orders',
          ...(variant === variants[4] ? due : rows).map(
            (r) =>
              (r.number || 'Local ' + r.id.slice(0, 8)) + ' · ' + r.state + ' · ' + amt(r.amount),
          ),
        ]
      : []),
    ...(variant === variants[0] || variant === variants[3] || variant === variants[4]
      ? [
          'Collections',
          ...records
            .filter((r) => variant !== variants[4] || pending(r.state))
            .map(
              ({ e, state, number }) =>
                number + ' · ' + paymentNames[e.method] + ' · ' + state + ' · ' + amt(e.amount),
            ),
        ]
      : []),
  ];
}
