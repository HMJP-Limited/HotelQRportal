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
) {
  const parts = ['tab=' + tab];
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
