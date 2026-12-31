type Data = Record<string, string>;
type Form = { title: string; area: string; fields: string; hint: string; review: boolean };
type Row = {
  outlet: string;
  name: string;
  status: string;
  variance: number;
  pending: number;
  unmatched: number;
  issues: number;
  cash: string;
  terminal: string;
  transfer: string;
  other: string;
};
type State = {
  caseOwners?: { id: string; name: string }[];
  reporting?: { view: boolean; download: boolean; register: boolean; notice: boolean };
  expenses: {
    id: string;
    status: string;
    amountMinor: number;
    reference: string | null;
    incurredOn: string;
  }[];
  day: string;
  today: string;
  currency: string;
  forms: Record<string, Form>;
  choices: Record<string, string[]>;
  staff: {
    id: string;
    name: string;
    assignment: string;
    duty: string | null;
    role: string;
    outlet: string | null;
  }[];
  controls: { kind: string; code: string; data: Data; id: string; revision: number }[];
  queue: {
    id: string;
    kind: string;
    state: string;
    note: string;
    data: Data;
    author: string;
    endorser: string;
    reviewer: string;
    decision: string;
    canDecide: boolean;
    canWithdraw: boolean;
    due: string;
    overdue: boolean;
    policy: Data;
  }[];
  departments: { id: string; name: string }[];
  outlets: { id: string; nameI18n: Data }[];
  devices?: { id: string; name: string; version: string | null; action: string }[];
  rooms: { id: string; number: string; occupied: boolean }[];
  work: import('./turnover.js').Job[];
  folios?: {
    id: string;
    number: string;
    reference: string;
    charges: { number: string; value: number; hold: boolean }[];
    base: { accommodation: number; paid: number };
    due: number;
    blocked: boolean;
  }[];
  night?: {
    cash: number;
    bank: number;
    room: number;
    pos: number;
    advances: number;
    receivable: number;
    audit?: {
      issues: string[];
      missing: string[];
      tax: number;
      company: number;
      balance: number;
      applied: number;
      charges: number;
      pending: {
        id: string;
        reference: string;
        method: string;
        total: string;
        eligible: boolean;
        carried: boolean;
        due: string | null;
        overdue: boolean;
      }[];
    };
    signature?: { ticket: string; at: string; digest: string };
    adjustments?: { source: string; day: string; amount: number }[];
    key: string;
    open: { reference: string }[];
    signed: boolean;
    rows: { ref: string; debit: string; credit: string; n: number }[];
  } | null;
  bookings: {
    id: string;
    room: string;
    reference: string;
    arrival: string;
    departure: string;
    state: string;
    nightly: number;
    price?: NightPrice;
    total?: number;
    revision?: number;
    source?: string;
    partySize?: number | null;
    termsRef?: string | null;
    contactRef?: string | null;
    responsible?: string | null;
    financePending?: boolean;
    expires: string;
    deposit: string;
  }[];
  evidence: {
    id: string;
    operation: string;
    reason: string;
    actor: string;
    created: string;
    fields: Data;
    result: Data;
  }[];
  periods: { document: string; day: string; fingerprint: string }[];
  retention: {
    officer: string;
    years: string;
    interval: string;
    overdue: boolean;
    last: string;
  } | null;

  finance: null | {
    management?: {
      prepayments?: Data[];
      payroll?: Data[];
      comparison?: Data[];
      movements?: Data[];
      dispatch?: Data[];
      cashflow?: Data[];
      aging?: Data[];
      counterparties?: Data[];
      controls?: Data[];
      activity?: Data[];
      fiscal?: Data[];
      bills: Data[];
      rollForward?: Data[];
      closingChecks?: Data[];
      priorComparison?: Data[];
      recipeCoverage?: Data[];
      profit: Data[];
      plan: Data[];
    };
    checks: { missing: number; unposted: number; currency: number };
    ready: boolean;
    days: { day: string; clear: boolean; signed: boolean; outlets: Row[] }[];
    names: { account: string }[];
    statement: {
      account: string;
      mapping?: Data;
      balance: string;
      category: string;
      verified: boolean;
    }[];
    ledger: {
      event: string;
      reference: string;
      debit: string;
      credit: string;
      amount: string | null;
    }[];
    drift: { event: string; previous: unknown; current_entry: unknown }[];
    exceptions: { number: string; outlet: string; total: number; paid: string }[];
  };
};
const labels: Data = {
  hr: 'HR',
  duty: 'Specialist duty',
  assignment: 'Employee and existing role',
  account: 'Settlement account',
  type: 'Room type code',
  code: 'Unique code',
  head: 'Department lead',
  hours: 'Escalate after (hours)',
  limit: 'Two-review threshold',
  officer: 'Audit reviewer',
  years: 'Retention (years)',
  interval: 'Review every (days)',
  start: 'Start date',
  end: 'End date',
  grade: 'Grade code',
  day: 'Review date',
  minutes: 'Hold duration (minutes)',
  actual: 'Signed balance',
  event: 'Original posting',
  arrival: 'Clock in',
  departure: 'Clock out',
  reference: 'Reference',
  contactRef: 'Private contact record ID',
  termsRef: 'Booking terms version',
  consentRef: 'Guest agreement record ID',
  agreedTotal: 'Agreed accommodation total',
  evidence: 'Evidence reference',
  digest: 'Restored fingerprint',
  ledger: 'Ledger account',
  total: 'Amount',
  version: 'Current version',
};
const label = (key: string) =>
  labels[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());
const tender = ['cash', 'terminal', 'transfer', 'other'] as const;
const words = (s: string) => s.replaceAll('_', ' ');
function options(d: State) {
  type List = [string, string][];
  const users: List = d.staff.map((s) => [s.id, s.name]);
  const opts: Record<string, List> = {
    ...Object.fromEntries(Object.entries(d.choices).map(([k, v]) => [k, v.map((x) => [x, x])])),
    caseOwner: (d.caseOwners ?? []).map((s) => [s.id, s.name + ' · ' + s.id.slice(-6)]),
    caseCode: d.controls
      .filter((r) => r.kind === 'CloseIssue' && r.data.state === 'Open')
      .map((r) => [r.code, r.data.reference + ' · ' + r.data.owner]),
    employee: users,
    supervisor: users,
    officer: users,
    head: users,
    budgetOwner: users,
    reviewer: users,
    substitute: users,
    expense: d.expenses.map((x) => [
      x.id,
      [
        x.reference || x.id,
        x.incurredOn.slice(0, 10),
        x.status,
        (x.amountMinor / 100).toFixed(2),
      ].join(' · '),
    ]),
    assignment: d.staff
      .filter((x) => !x.outlet)
      .map((s) => [s.assignment, s.name + ' · ' + words(s.role)]),
    worker: d.staff.filter((s) => s.duty === 'Housekeeping').map((s) => [s.id, s.name]),
    department: d.departments.map((x) => [x.id, x.name]),
    device: (d.devices ?? []).map((x) => [
      x.id,
      x.name + ' · ' + (x.version ?? 'Unknown') + ' · ' + x.action,
    ]),
    room: d.rooms.map((x) => [x.id, 'Room ' + x.number + (x.occupied ? ' · occupied' : '')]),
    location: [
      ['shared', 'Shared'],
      ...d.outlets.map((x) => [x.id, x.nameI18n.en || x.id] as [string, string]),
    ],
    booking: d.bookings
      .filter((b) => ['Held', 'Confirmed', 'In house'].includes(b.state))
      .map((x) => [x.id, x.reference + ' · ' + x.state]),
    centre: d.controls
      .filter(
        (x) => x.kind === 'Centre' && !!x.data.code && !!x.data.start && x.data.start <= d.today,
      )
      .sort((a, b) => a.data.start!.localeCompare(b.data.start!))
      .map((x) => [x.data.code!, x.data.name + ' · ' + x.data.code]),
    plan: d.controls
      .filter((x) => x.kind === 'Rate')
      .map((x) => [x.code, x.code + ' · ' + x.data.type + ' · ' + x.data.nightly]),
    period: d.periods.map((x) => [x.document, x.day]),
    event: (d.finance?.ledger || [])
      .filter((x) => Number(x.amount) > 0 && !x.event.startsWith('correction/'))
      .map((x) => [
        x.event,
        x.reference + ' · ' + x.debit + ' → ' + x.credit + ' · ' + Number(x.amount) / 100,
      ]),
    invoice: d.controls
      .filter((x) => x.kind === 'TradeBill')
      .map((x) => [x.code, x.code + ' · ' + x.data.party]),
    ledger: (d.finance?.names || []).map((x) => [x.account, x.account]),
  };
  return Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, new Map(v)]));
}

export { type Data, type State, options, label, words, tender };

// Carry the revision that was selected, even if background refresh changes the list.
export function bookingOptions(d: Pick<State, 'bookings' | 'today' | 'rooms'>, op: string) {
  const states: Record<string, string[]> = {
    PrepareRoom: ['Confirmed'],
    Arrival: ['Confirmed'],
    Departure: ['In house'],
    Deposit: ['In house', 'Confirmed'],
    Confirm: ['Held'],
    Cancel: ['Enquiry', 'Held', 'Confirmed'],
    Convert: ['Enquiry'],
    Amend: ['Enquiry', 'Held', 'Confirmed'],
    NoShow: ['Confirmed'],
  };
  return d.bookings
    .filter(
      (b) =>
        states[op]?.includes(b.state) &&
        (op !== 'NoShow' || b.arrival < d.today) &&
        (op !== 'Arrival' || b.arrival === d.today),
    )
    .map((b) => ({
      id: b.revision && !['Deposit', 'Departure'].includes(op) ? b.id + '@' + b.revision : b.id,
      name: [
        b.reference,
        d.rooms.find((r) => r.id === b.room)?.number,
        b.arrival,
        b.state,
        b.financePending ? 'Finance review' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    }));
}
export function bookingFields(data: Data): Data {
  if (data.room?.includes('@') && Object.hasOwn(data, 'version')) {
    const [room = '', version = ''] = data.room.split('@');
    return { ...data, room, version };
  }
  if (!data.booking?.includes('@')) return data;
  const separator = data.booking.lastIndexOf('@');
  const booking = data.booking.slice(0, separator),
    bookingRevision = data.booking.slice(separator + 1);
  return { ...data, booking, bookingRevision };
}

export type NightPrice = {
  revision: number;
  total: number;
  inclusive: boolean;
  taxBps: number;
  requiresApproval: boolean;
  approval?: string;
  lines: {
    date: string;
    terms: string;
    category: string;
    name: string;
    base: number;
    supplement: number;
    discount: number;
    tax: number;
    fee: number;
    total: number;
  }[];
};
