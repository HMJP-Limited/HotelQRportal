import { nativeOrderTimes } from './order-times';
export const paymentNames: Record<string, string> = {
  manual_pos: 'POS terminal',
  manual_transfer: 'Bank transfer',
  cash_on_delivery: 'Cash',
  room_charge: 'Room charge',
  card: 'Online card',
  owner_internal: 'Executive Account',
};
export function registerPath(
  o: { id: string; propertyId: string },
  q: string,
  day: string,
  through: string,
  method: string,
  status: string,
  page: number,
  size: number,
) {
  const date = (v: string) =>
    /^\d{4}-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().startsWith(v);
  if (
    ![10, 20, 50, 100].includes(size) ||
    page < 1 ||
    (!['today', 'all'].includes(day) && !date(day)) ||
    (through && (!date(day) || !date(through) || through < day))
  )
    return '';
  const params = {
    day,
    outletId: o.id,
    page,
    pageSize: size,
    q: q.trim(),
    through,
    paymentMethod: method,
    status,
  };
  return (
    '/staff/assisted-orders/all/' +
    o.propertyId +
    '?' +
    Object.entries(params)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))
      .join('&')
  );
}
export function correction(
  b: { method: string; revision: number; paymentId: string },
  reference: string,
  reason: string,
  verified: string,
) {
  if (
    !['manual_pos', 'manual_transfer'].includes(b.method) ||
    verified !== 'Verified' ||
    !reference.trim() ||
    reason.trim().length < 5
  )
    throw Error('Verify the original collection, reference and reason.');
  return {
    paymentId: b.paymentId,
    revision: b.revision,
    from: b.method,
    to: b.method === 'manual_pos' ? 'manual_transfer' : 'manual_pos',
    reference: reference.trim(),
    reason: reason.trim(),
    verified: true,
  };
}
export type SplitTicket = {
  id: string;
  number: string;
  dailyNumber?: string;
  revision: number;
  destination: string;
  source: string;
  receiving: string;
  origin: string;
  location: string;
  change: string;
  section: 'food' | 'drinks';
  print_state: string;
  stage: string;
  work: boolean;
  auto: boolean;
  manage: boolean;
  issue?: string;
  delta?: string[];
  placedAt: string;
  paidAt?: string | null;
  clockState?: string;
  postedAt?: string | null;
  lines: { qty: number; name: string; options: string[]; notes: string; allergens: string[] }[];
};
export function prepRows(t: SplitTicket, copy: boolean, zone = 'Africa/Lagos') {
  return [
    ...(copy ? ['*** REPRINT ***'] : []),
    t.section === 'food' ? 'KITCHEN TICKET' : 'BAR TICKET',
    t.change + ' / v' + t.revision,
    t.receiving,
    'From ' + t.origin,
    t.location,
    t.number,
    ...(t.dailyNumber ? ['Record ID: ' + t.dailyNumber] : []),
    nativeOrderTimes(t, zone),
    ...(t.delta?.length
      ? ['CHANGES', ...t.delta, ...(t.lines.length ? ['CURRENT TOTAL ITEMS'] : [])]
      : []),
    ...t.lines.flatMap((l) => [
      '------------------------------',
      l.qty + ' x ' + l.name,
      ...l.options,
      ...(l.notes ? ['Note: ' + l.notes] : []),
      ...(l.allergens.length ? ['Allergens: ' + l.allergens.join(', ')] : []),
    ]),
  ];
}
export function checkTicket(t: SplitTicket, outlet: string, auto: boolean, reason?: string) {
  if (!t.work || t.destination !== outlet || (auto && (!t.auto || t.print_state !== 'pending')))
    throw Error('Check receiving station and ticket');
  if (t.print_state !== 'pending' && (!reason || reason.trim().length < 5))
    throw Error('Enter a reprint reason of at least five characters');
  return t.print_state === 'pending' ? 'claim' : 'reprint';
}
export async function sendTicket(
  claim: () => Promise<unknown>,
  output: () => Promise<boolean>,
  finish: (action: 'sent' | 'failed') => Promise<unknown>,
) {
  await claim();
  let sent = false;
  try {
    sent = await output();
  } finally {
    await finish(sent ? 'sent' : 'failed');
  }
  if (!sent) throw Error('Output unconfirmed. Check paper before reprinting.');
}
export function amount31(value: string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value.trim()))
    throw Error('Enter an amount with up to two decimals');
  const n = Math.round(Number(value) * 100);
  if (n > 2147483647) throw Error('Amount exceeds till limit');
  return n;
}
export type Entry31 = {
  id: string;
  order: string | null;
  request: string | null;
  at: number;
  amount: number;
  revision: number;
  method: string;
  tendered: number | null;
  reference: string | null;
};
export function record31(
  entries: Entry31[],
  bill: {
    order: string | null;
    localMethod?: string;
    request?: string;
    amount: number;
    method: string;
    revision: number;
  },
  value: string,
  at: number,
  id: string,
): Entry31 {
  if (
    !!bill.order === !!bill.request ||
    (bill.request &&
      (bill.method !== (bill.localMethod ?? 'cash_on_delivery') || bill.revision !== 1)) ||
    entries.length >= 250 ||
    entries.some((e) => (bill.request ? e.request === bill.request : e.order === bill.order)) ||
    !Number.isSafeInteger(bill.amount) ||
    bill.amount <= 0
  )
    throw Error('Check the outstanding bill and shift');
  const cash = bill.method === 'cash_on_delivery',
    tendered = cash ? amount31(value) : null,
    reference = cash ? null : value.trim().toUpperCase();
  if (
    cash
      ? tendered === null || tendered < bill.amount
      : !['manual_pos', 'manual_transfer'].includes(bill.method) ||
        !reference ||
        !/^[A-Z0-9][A-Z0-9./_-]{3,79}$/.test(reference) ||
        entries.some((e) => e.reference === reference)
  )
    throw Error('Check tendered cash or enter a unique transaction reference');
  return {
    id,
    at,
    amount: bill.amount,
    order: bill.order,
    request: bill.request ?? null,
    revision: bill.revision,
    method: bill.method,
    tendered,
    reference,
  };
}
export function shiftDate(at: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(at);
  return ['year', 'month', 'day'].map((k) => parts.find((p) => p.type === k)?.value).join('-');
}
