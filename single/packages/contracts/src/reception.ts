export type DeskBooking = {
  detail?: DeskDetail;
  id: string;
  reference: string;
  number: string;
  arrival: string;
  departure: string;
  state: string;
  guest: string | null;
};
export type ReceptionDesk = {
  paymentAlerts?: string[];
  board?: RoomBoard;
  work?: QueuePage;
  properties: { id: string; name: string }[];
  property: string;
  operator: string;
  operatorId: string;
  layout: '08' | '12' | null;
  today: string;
  now: string;
  shift: { startsAt: string; endsAt: string; role: string } | null;
  guestAccess: boolean;
  manage: boolean;
  bookings: DeskBooking[];
  selected: DeskBooking | null;
  more: boolean;
};
export const deskSections = ['Today', 'Rooms', 'Calendar', 'Guests', 'Shift'] as const;
export type DeskSection = (typeof deskSections)[number];
export function deskPath(
  property: string,
  tab: DeskSection,
  selected: string,
  work: QueueQuery = {},
  start?: string,
) {
  const parts = ['tab=' + tab];
  if (tab === 'Calendar' && start) parts.push('start=' + encodeURIComponent(start));
  if (work.queue)
    for (const [key, value] of Object.entries(work))
      if (value) parts.push(key + '=' + encodeURIComponent(String(value)));
  if (property) parts.push('propertyId=' + encodeURIComponent(property));
  if (selected) parts.push('booking=' + encodeURIComponent(selected));

  return '/staff/reception/workspace?' + parts.join('&');
}
export function deskDate(value: string | number, clock = false) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    ...(clock
      ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
      : { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
  }).format(new Date(value));
}

export const deskQueues = [
  'Arrivals',
  'Departures',
  'In-house',
  'Pending transfers',
  'Expiring holds',
  'Outstanding balances',
  'Cleaning',
  'Repairs',
  'Handovers',
] as const;
export type DeskQueue = (typeof deskQueues)[number];
export const deskFilters = ['floor', 'category', 'source', 'date', 'clerk'] as const;
export type QueueFilters = Partial<Record<(typeof deskFilters)[number], string>>;
export type QueueQuery = QueueFilters & { queue?: DeskQueue; page?: number };
export type QueueItem = {
  id: string;
  booking?: string;
  title: string;
  detail: string;
  owner: string | null;
  due: string | null;
  overdue: boolean;
};
export type QueuePage = {
  rows: QueueItem[];
  total: number;
  page: number;
  queues: DeskQueue[];
  choices: Record<
    Exclude<(typeof deskFilters)[number], 'date'>,
    { value: string; label: string }[]
  >;
};
export type DeskDetail = {
  partySize?: number | null;
  revision: number;
  operation?: 'Convert' | 'NoShow' | 'Confirm' | 'Arrival' | 'Departure';
  action: string;
  explanation: string;
  owner: string | null;
  readiness: string;
  transfer: boolean;
  balance: number | null;
  currency: string;
  expires: string | null;
  source: string;
};
export const defaultDeskTiming = {
  holdMinutes: 60,
  cleanMinutes: 90,
  repairMinutes: 240,
  handoverMinutes: 120,
};
export function queueLine(row: QueueItem) {
  return [
    row.overdue ? 'Overdue' : '',
    row.detail,
    row.owner || 'Unassigned',
    row.due ? 'Due ' + deskDate(row.due) + ' WAT' : 'No deadline',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function detailLines(d: DeskDetail) {
  return [
    d.action,
    d.explanation,
    d.readiness,
    d.balance !== null ? 'Balance ' + d.currency + ' ' + (d.balance / 100).toFixed(2) : '',
    d.transfer ? 'Bank transfer awaiting verification' : '',
    d.expires ? 'Hold expires ' + deskDate(d.expires) + ' WAT' : '',
    d.source + ' · ' + (d.owner || 'Unassigned') + ' · v' + d.revision,
  ].filter(Boolean);
}
export function deskOperation(b?: DeskBooking | null) {
  const d = b?.detail;
  if (!b || !d) return;
  const op = d.operation;
  if (op) return { kind: op, booking: op === 'Departure' ? b.id : b.id + '@' + d.revision };
}
export function visibleQueues(manage: boolean) {
  return deskQueues.filter(
    (q) => manage || !['Handovers', 'Pending transfers', 'Outstanding balances'].includes(q),
  );
}
export function dateLabel(q?: DeskQueue) {
  return q === 'Arrivals'
    ? 'Arrival date'
    : q === 'Repairs'
      ? 'Block start'
      : q === 'Outstanding balances'
        ? 'Arrival or departure date'
        : q === 'In-house' || q === 'Departures'
          ? 'Departure date'
          : 'Due date';
}

export type RoomEvent = {
  kind: 'Held' | 'Confirmed' | 'Occupied' | 'Blocked';
  start: string;
  end: string | null;
  reference?: string;
  booking?: string;
  expires?: string | null;
  label?: string;
};
export type RoomTile = {
  id: string;
  number: string;
  floor: string | null;
  category: string | null;
  approved: boolean;
  cleaning: string;
  occupied: boolean;
  blocked: boolean;
  next: RoomEvent | null;
  events: RoomEvent[];
};
export type RoomBoard = { start: string; end: string; days: number; rooms: RoomTile[] };
export type QuoteRange = { start: string; end: string; guests: string };
export type DeskOffer = {
  room: string;
  number: string;
  plan: string;
  total: number;
  version: string;
  restricted: boolean;
};
export type DeskQuote = { currency: string; offers: DeskOffer[]; original: number | null };
export type QuoteTarget = {
  partySize?: number | null;
  id: string;
  revision: number;
  reference: string;
  arrival: string;
  departure: string;
};
export const quoteSources = [
  'Walk-in',
  'Phone',
  'WhatsApp',
  'Website',
  'Third party',
  'Corporate',
  'Other',
];
export function shiftDay(day: string, n: number) {
  return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
}
export function holdClock(iso: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));
  return seconds
    ? 'Hold · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + ' left'
    : 'Hold expired · refresh';
}
export function roomLabel(r: RoomTile) {
  return [
    'Room ' + r.number,
    r.floor ? 'Floor ' + r.floor : '',
    r.category,
    r.occupied ? 'Occupied' : 'Vacant',
    r.cleaning === 'Released'
      ? 'Inspected and released'
      : r.cleaning === 'Cleaned'
        ? 'Awaiting inspection'
        : r.cleaning === 'Unassigned'
          ? 'Inspection unverified'
          : 'Cleaning · ' + r.cleaning,
    r.blocked ? 'Repair block' : 'No current repair block',
    r.approved ? 'Inventory active' : 'Inventory inactive',
    r.next
      ? 'Next · ' + r.next.kind + ' ' + r.next.start.slice(0, 10) + ' · ' + r.next.reference
      : 'No upcoming reservation',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function eventLabel(event: RoomEvent) {
  return [
    event.kind,
    event.reference,
    event.start + ' → ' + (event.end || 'Until released'),
    event.label,
  ]
    .filter(Boolean)
    .join(' · ');
}
export function quoteTarget(b?: DeskBooking | null): QuoteTarget | undefined {
  if (b?.detail && ['Confirmed', 'Held', 'Enquiry'].includes(b.state))
    return {
      id: b.id,
      revision: b.detail.revision,
      partySize: b.detail.partySize,
      reference: b.reference,
      arrival: b.arrival,
      departure: b.departure,
    };
}
export function quotePath(property: string, r: QuoteRange, target?: QuoteTarget) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(r.start) ||
    !/^\d{4}-\d\d-\d\d$/.test(r.end) ||
    !(Date.parse(r.end) > Date.parse(r.start)) ||
    !/^\d{1,3}$/.test(r.guests) ||
    +r.guests < 1 ||
    +r.guests > 100
  )
    throw Error('Enter a valid arrival, a later departure and 1–100 guests.');
  return (
    '/staff/reception/quotes/' +
    property +
    '?start=' +
    r.start +
    '&end=' +
    r.end +
    '&guests=' +
    r.guests +
    (target ? '&booking=' + encodeURIComponent(target.id) + '&revision=' + target.revision : '')
  );
}
export function moneyLabel(currency: string, minor: number) {
  return (
    currency +
    ' ' +
    (minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}
export function changeLabel(q: DeskQuote, o: DeskOffer) {
  return q.original === null
    ? moneyLabel(q.currency, o.total)
    : 'Current ' +
        moneyLabel(q.currency, q.original) +
        ' → New ' +
        moneyLabel(q.currency, o.total) +
        ' · Difference ' +
        (o.total > q.original ? '+' : '') +
        moneyLabel(q.currency, o.total - q.original);
}
export function quoteFields(
  range: QuoteRange,
  offer: DeskOffer,
  details: Record<string, string>,
  target?: QuoteTarget,
) {
  const common = { ...range, room: offer.room, plan: offer.plan, quoteVersion: offer.version };
  if (target)
    return {
      ...common,
      booking: target.id,
      bookingRevision: String(target.revision),
      agreedTotal: (offer.total / 100).toFixed(2),
      consentRef: details.consentRef,
    };
  return {
    ...common,
    reference: details.reference,
    contactRef: details.contactRef,
    termsRef: details.termsRef,
    bookingSource: details.source,
    ...(details.minutes ? { minutes: details.minutes } : {}),
  };
}
