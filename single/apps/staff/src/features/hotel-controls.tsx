import { useState, useRef, type ReactNode } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  BookOpenCheck,
  CalendarDays,
  RefreshCw,
  ClipboardCheck,
  ShieldCheck,
  Users,
  CheckCircle2,
  Clock3,
  AlertCircle,
  ChevronDown,
} from 'lucide-react';
import { base } from '../lib/hotel-controls.js';
import { api } from '../lib/api.js';
import './hotel-controls.css';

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
  rooms: { id: string; number: string; occupied: boolean }[];
  work: { room: string; worker: string; state: string; version: number }[];
  bookings: {
    id: string;
    room: string;
    reference: string;
    arrival: string;
    departure: string;
    state: string;
    nightly: number;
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
function table(head: string[], rows: ReactNode[][], empty = 'No records yet') {
  return rows.length ? (
    <div className="hc-scroll">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((x, j) => (
                <td key={j}>{x}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="hc-muted">{empty}</p>
  );
}
function options(d: State) {
  type List = [string, string][];
  const users: List = d.staff.map((s) => [s.id, s.name]);
  const opts: Record<string, List> = {
    ...Object.fromEntries(Object.entries(d.choices).map(([k, v]) => [k, v.map((x) => [x, x])])),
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
    room: d.rooms.map((x) => [x.id, 'Room ' + x.number + (x.occupied ? ' · occupied' : '')]),
    location: [
      ['shared', 'Shared'],
      ...d.outlets.map((x) => [x.id, x.nameI18n.en || x.id] as [string, string]),
    ],
    booking: d.bookings
      .filter((b) => ['Held', 'Confirmed'].includes(b.state))
      .map((x) => [x.id, x.reference + ' · ' + x.state]),
    centre: d.controls
      .filter((x) => x.kind === 'Centre' && x.data.start <= d.today)
      .sort((a, b) => a.data.start.localeCompare(b.data.start))
      .map((x) => [x.data.code, x.data.name + ' · ' + x.data.code]),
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
    ledger: (d.finance?.names || []).map((x) => [x.account, x.account]),
  };
  return Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, new Map(v)]));
}
function fields(v: Data, opts: ReturnType<typeof options>) {
  return (
    <dl className="hc-facts">
      {Object.entries(v)
        .filter(([k]) => k !== 'key')
        .map(([key, x]) => (
          <div key={key}>
            <dt>{label(key)}</dt>
            <dd>{opts[key]?.get(x) ?? (typeof x === 'object' ? JSON.stringify(x) : x)}</dd>
          </div>
        ))}
    </dl>
  );
}
function Accounts({
  d,
  format,
  outlet,
}: {
  d: State;
  format: (n: string | number) => string;
  outlet: (s: string) => string;
}) {
  const f = d.finance!;
  const day = f.days[6];
  return (
    <>
      <section>
        <h2>Seven-day reconciliation</h2>
        <p>
          Through {d.day} · {f.days.filter((x) => x.signed).length} of 7 signed ·{' '}
          {f.ready ? 'Ready for period review' : 'Checks outstanding'}
        </p>
        <div className="hc-days">
          {f.days.map((x) => (
            <div key={x.day} data-state={x.signed ? 'ok' : x.clear ? 'review' : 'open'}>
              {x.signed ? <CheckCircle2 /> : x.clear ? <Clock3 /> : <AlertCircle />}
              <b>{x.day.slice(5)}</b>
              <small>{x.signed ? 'Verified' : x.clear ? 'To sign' : 'Open'}</small>
            </div>
          ))}
        </div>
        {table(
          [
            'Outlet',
            'Day',
            'Cash',
            'POS',
            'Transfer',
            'Other',
            'Open orders',
            'Unmatched',
            'Till difference¹',
            'Issues',
          ],
          day.outlets.map((x) => [
            x.name,
            x.status,
            ...tender.map((t) => format(x[t])),
            x.pending,
            x.unmatched,
            format(x.variance),
            x.issues,
          ]),
        )}
        <small>
          ¹ Absolute till and day variances. Incomplete counts also block review. Use Store &amp;
          Inventory to match receipts and review trading days.
        </small>
      </section>
      <details open={f.drift.length > 0}>
        <summary>Late changes to closed periods · {f.drift.length}</summary>
        {f.drift.map((x) => (
          <pre key={x.event}>{JSON.stringify(x, null, 2)}</pre>
        ))}
        {!f.drift.length && <p>No differences found.</p>}
      </details>
      <details>
        <summary>
          Unresolved orders through {d.day} · {f.exceptions.length}
        </summary>
        <p>Check fulfilment and receipts before changing an order. Internal orders are excluded.</p>
        {table(
          ['Order', 'Outlet', 'Total', 'Captured'],
          f.exceptions.map((x) => [x.number, outlet(x.outlet), format(x.total), format(x.paid)]),
        )}
      </details>
      <details open>
        <summary>Account balances · {f.statement.length}</summary>
        <p>
          {f.ready ? 'All checks complete.' : 'Provisional figures.'} {f.checks.missing} missing
          costs · {f.checks.currency} currency exceptions · {f.checks.unposted} pending or unposted
          expenses
        </p>
        {table(
          ['Statement line', 'Balance'],
          ['Asset', 'Liability', 'Equity', 'Income', 'Expense'].map((category) => [
            category,
            format(
              f.statement
                .filter((a) => a.category === category)
                .reduce((total, a) => total + Number(a.balance), 0) *
                (['Asset', 'Expense'].includes(category) ? 1 : -1),
            ),
          ]),
        )}
        <small>
          Closing position through {d.day}. Income and expense totals are cumulative. Balances below
          show debits as positive and credits as negative.
        </small>
        {table(
          ['Account', 'Class', 'Code', 'Centre', 'Net debit', 'Review'],
          f.statement.map((a) => [
            a.account,
            a.category,
            a.mapping?.code || 'Unmapped',
            a.mapping?.centre || '—',
            format(a.balance),
            a.verified ? 'Verified' : 'Due',
          ]),
        )}
      </details>
      <details>
        <summary>Daily journal · {f.ledger.length}</summary>
        {table(
          ['Reference', 'Debit', 'Credit', 'Amount', 'Source'],
          f.ledger.map((x) => [
            x.reference,
            x.debit,
            x.credit,
            x.amount === null ? 'Missing cost' : format(x.amount),
            x.event,
          ]),
        )}
      </details>
    </>
  );
}

export function HotelControls({ hotel, user }: { hotel: string; user: string }) {
  const [date, setDate] = useState('');
  const [area, select] = useState('');
  const [kind, pick] = useState('');
  const [room, choose] = useState('');
  const [filter, search] = useState('');
  const [nonce, reset] = useState(0);
  const [notice, say] = useState('');
  const key = useRef({ data: '', id: '' });
  const url = base + '/' + hotel;
  const result = useQuery({
    queryKey: ['hotel-controls', hotel, user, date],
    queryFn: () => api<State>(url + (date ? '?day=' + date : '')),
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  const mutation = useMutation({
    mutationFn: (body: string) =>
      api<{ message: string }>(url, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json' },
      }),
    onSuccess: async (r) => {
      key.current = { data: '', id: '' };
      say(r.message);
      reset((x) => x + 1);
      await result.refetch();
    },
  });
  function send(op: string, values: Data, reason: string) {
    const data = JSON.stringify({ kind: op, fields: values, reason });
    if (data !== key.current.data) key.current = { data, id: crypto.randomUUID() };
    say('');
    mutation.mutate(JSON.stringify({ kind: op, fields: values, reason, id: key.current.id }));
  }
  if (result.error)
    return (
      <p role="alert">
        {result.error.message} <button onClick={() => result.refetch()}>Retry</button>
      </p>
    );
  if (!result.data)
    return <div role="status" aria-label="Loading hotel controls" className="hc-loading" />;
  const d = result.data,
    opts = options(d);
  const tabs = [
    ...new Set([
      ...(d.finance ? ['Accounts'] : []),
      ...Object.values(d.forms).map((x) => x.area),
      'Reviews',
      'History',
    ]),
  ];
  const active = tabs.includes(area) ? area : tabs[0];
  const forms = Object.entries(d.forms).filter(([, f]) => f.area === active);
  const op = forms.find(([k]) => k === kind)?.[0] ?? forms[0]?.[0];
  const form = d.forms[op];
  const format = (n: number | string) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: d.currency }).format(
      Number(n) / 100,
    );
  const roomName = (s: string) => opts.room.get(s) || s;
  const person = (s: string) => opts.employee.get(s) || s;
  const waiting = d.queue.filter((t) => t.canDecide);
  const list = d.controls.filter((x) => x.kind === op);
  function input(name: string) {
    const type = ['start', 'end', 'day'].includes(name)
      ? 'date'
      : ['arrival', 'departure'].includes(name)
        ? 'time'
        : ['minutes', 'guests', 'hours', 'interval', 'capacity', 'years'].includes(name)
          ? 'number'
          : 'text';
    const money = [
      'actual',
      'total',
      'nightly',
      'salary',
      'allowance',
      'deduction',
      'limit',
    ].includes(name);
    if (name === 'counts')
      return (
        <div key={name} className="hc-full">
          {d.finance?.days[6].outlets.map((x) => (
            <fieldset key={x.outlet}>
              <legend>
                {x.name} · {d.currency}
              </legend>
              {tender.map((k) => (
                <label key={k}>
                  {k === 'terminal' ? 'POS' : label(k)}
                  <input required name={x.outlet + k} inputMode="decimal" />
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      );
    if (name === 'day' && op === 'Attendance')
      return (
        <label key={name}>
          Work date
          <input type="date" name="day" required max={d.today} defaultValue={d.today} />
        </label>
      );
    if (name === 'day') return <input key={name} type="hidden" name="day" value={d.day} />;
    if (name === 'version')
      return (
        <input
          key={name}
          type="hidden"
          name="version"
          value={d.work.find((x) => x.room === room)?.version ?? 0}
        />
      );
    return (
      <label key={name}>
        {label(name)}
        {money ? ' · ' + d.currency : ''}
        {opts[name] ? (
          <select
            name={name}
            required
            defaultValue=""
            onChange={(e) => {
              if (name === 'room') choose(e.target.value);
            }}
          >
            <option value="" disabled>
              {opts[name].size ? 'Select…' : 'No eligible records'}
            </option>
            {Array.from(opts[name], ([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        ) : (
          <input
            name={name}
            required
            type={type}
            maxLength={160}
            inputMode={money ? 'decimal' : undefined}
            placeholder={
              ['code', 'grade', 'type'].includes(name)
                ? 'Uppercase code'
                : money
                  ? '0.00'
                  : undefined
            }
          />
        )}
      </label>
    );
  }
  const pending = mutation.isPending;
  const feedback = (notice || mutation.error) && (
    <p className="hc-notice" role={mutation.error ? 'alert' : 'status'}>
      {mutation.error?.message || notice}
    </p>
  );

  return (
    <>
      <header>
        <div>
          <small>MANAGEMENT</small>
          <h1>Hotel controls</h1>
          <p>Review decisions, verify balances and manage hotel records.</p>
        </div>
        <button onClick={() => result.refetch()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>
      <nav className="hc-tabs" aria-label="Hotel controls">
        {tabs.map((t) => {
          const Icon =
            (
              {
                Accounts: BookOpenCheck,
                People: Users,
                Governance: ShieldCheck,
                Reservations: CalendarDays,
                Reviews: ClipboardCheck,
              } as Record<string, typeof Users>
            )[t] ?? Clock3;
          return (
            <button
              key={t}
              disabled={pending}
              aria-pressed={active === t}
              onClick={() => {
                select(t);
                pick('');
                say('');
                mutation.reset();
                search('');
              }}
            >
              <Icon size={17} />
              {t}
              {t === 'Reviews' && waiting.length > 0 && ' · ' + waiting.length}
            </button>
          );
        })}
      </nav>
      {active === 'Accounts' && d.finance && (
        <>
          <label className="hc-date">
            Review through
            <input
              type="date"
              value={d.day}
              max={d.today}
              disabled={pending}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </label>
          <Accounts d={d} format={format} outlet={(s) => opts.location.get(s) || s} />
        </>
      )}
      {active === 'Reservations' && (
        <>
          <section>
            <h2>Rooms and availability</h2>
            <p>
              Local calendar only. Check external reservations and live stays before holding a room.
              Departure day is excluded.
            </p>
            {table(
              ['Room', 'Type', 'Occupancy', 'Locked nights', 'Housekeeping', 'Assigned to'],
              d.rooms.map((r) => {
                const work = d.work.find((x) => x.room === r.id);
                return [
                  r.number,
                  d.controls.find((x) => x.kind === 'RoomType' && x.code === r.id)?.data.type ||
                    '—',
                  r.occupied ? 'Occupied' : 'No active stay',
                  d.bookings
                    .filter(
                      (b) =>
                        b.room === r.id &&
                        ['Confirmed', 'Held'].includes(b.state) &&
                        b.departure > d.today,
                    )
                    .map((b) => (
                      <div key={b.id}>
                        {b.arrival} → {b.departure}
                      </div>
                    )),
                  work?.state || 'Unassigned',
                  work ? person(work.worker) : '—',
                ];
              }),
            )}
          </section>
          {!!d.bookings.length && (
            <details open>
              <summary>Local bookings · {d.bookings.length}</summary>
              {table(
                ['Reference', 'Room', 'Dates', 'Status', 'Rate', 'Deposit'],
                d.bookings.map((b) => [
                  b.reference,
                  roomName(b.room),
                  b.arrival + ' → ' + b.departure,
                  b.state +
                    (b.state === 'Held' ? ' until ' + new Date(b.expires).toLocaleString() : ''),
                  format(b.nightly),
                  format(b.deposit),
                ]),
              )}
            </details>
          )}
        </>
      )}
      {active === 'Governance' && (
        <>
          {d.retention && (
            <section>
              <h2>Evidence review</h2>
              <p>
                {person(d.retention.officer)} · {d.retention.years} years minimum · Every{' '}
                {d.retention.interval} days · {d.retention.overdue ? 'Review due' : 'Reviewed'}
              </p>
            </section>
          )}
          {d.periods.length > 0 && (
            <details>
              <summary>Closed period fingerprints</summary>
              {table(
                ['Period', 'Document', 'SHA-256'],
                d.periods.map((x) => [x.day, x.document, x.fingerprint]),
              )}
            </details>
          )}
          {d.forms.Duty && (
            <details>
              <summary>Current specialist duties</summary>
              {table(
                ['Staff', 'Assignment', 'Duty'],
                d.staff.filter((x) => x.duty).map((x) => [x.name, words(x.role), x.duty]),
                'No specialist duties assigned.',
              )}
            </details>
          )}
          {d.controls.some((x) => x.kind === 'Enforce') && (
            <p>
              Verified closing is mandatory from{' '}
              {d.controls.find((x) => x.kind === 'Enforce')?.data.start}.
            </p>
          )}
        </>
      )}
      {form && (
        <section>
          <div className="hc-row">
            <h2>{form.title}</h2>
            <label>
              Action
              <select
                value={op}
                disabled={pending}
                onChange={(e) => {
                  pick(e.target.value);
                  say('');
                  mutation.reset();
                  choose('');
                }}
              >
                {forms.map(([k, x]) => (
                  <option value={k} key={k}>
                    {x.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            {form.hint}{' '}
            {op !== 'Attendance' && form.fields.includes('day') && 'Review date · ' + d.day}
          </p>
          <form
            key={op + d.day + nonce}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const values = Object.fromEntries(
                form.fields.split(' ').map((k) => [k, String(data.get(k) ?? '')]),
              );
              if (op === 'Daily')
                values.counts = JSON.stringify(
                  d.finance?.days[6].outlets.map((x) => ({
                    outlet: x.outlet,
                    ...Object.fromEntries(tender.map((t) => [t, data.get(x.outlet + t)])),
                  })),
                );
              send(op, values, String(data.get('reason')));
            }}
          >
            {form.fields.split(' ').map(input)}
            <label className="hc-full">
              Reason or supporting note
              <input
                name="reason"
                required
                minLength={5}
                maxLength={300}
                placeholder="Explain this decision without including private credentials"
              />
            </label>
            {op === 'Enforce' && (
              <label className="hc-full">
                <span>
                  <input type="checkbox" required /> I approve permanent enforcement for this hotel.
                </span>
              </label>
            )}
            <button className="hc-primary" disabled={pending}>
              {pending ? 'Saving…' : form.review ? 'Submit for review' : form.title}
            </button>
          </form>
          {feedback}
        </section>
      )}
      {!!list.length && (
        <details open>
          <summary>Saved records · {list.length}</summary>
          {list.map((r) => (
            <div key={r.id}>{fields(r.data, opts)}</div>
          ))}
        </details>
      )}
      {active === 'Reviews' && (
        <section>
          <h2>Approval queue</h2>
          <p>
            {waiting.length} awaiting your decision · {waiting.filter((t) => t.overdue).length}{' '}
            overdue
          </p>
          {feedback}
          {!d.queue.length && <p>No requests in your scope.</p>}
          {d.queue.map((t) => (
            <details key={t.id} open={t.canDecide || undefined}>
              <summary>
                {d.forms[t.kind]?.title ?? t.kind} · {t.state}{' '}
                {t.overdue && ['Pending', 'Endorsed'].includes(t.state) ? '· Escalated' : ''} ·{' '}
                {person(t.author)}
              </summary>
              <p>{t.note}</p>
              <small>
                Due {new Date(t.due).toLocaleString()} ·{' '}
                {t.policy.two === 'yes' ? 'Two reviews' : 'One review'}
                {t.policy.reviewer
                  ? ' · ' + person(t.policy.reviewer) + ' / ' + person(t.policy.substitute)
                  : ''}
              </small>
              {fields(t.data, opts)}
              {t.endorser && <p>Endorsed by {person(t.endorser)}</p>}
              {t.decision && (
                <p>
                  {t.reviewer ? person(t.reviewer) : person(t.author)} · {t.decision}
                </p>
              )}
              {(t.canWithdraw || t.canDecide) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const submit = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
                    if (submit)
                      send(
                        submit.value,
                        { ticket: t.id },
                        String(new FormData(e.currentTarget).get('reason')),
                      );
                  }}
                >
                  <label className="hc-full">
                    Decision note
                    <input required name="reason" minLength={5} maxLength={300} />
                  </label>
                  {t.canWithdraw ? (
                    <button value="Withdraw" disabled={pending}>
                      Withdraw
                    </button>
                  ) : (
                    <>
                      <button value="Reject" disabled={pending}>
                        Reject
                      </button>
                      <button className="hc-primary" value="Approve" disabled={pending}>
                        {t.policy.two === 'yes' && !t.endorser ? 'Endorse' : 'Approve'}
                      </button>
                    </>
                  )}
                </form>
              )}
            </details>
          ))}
        </section>
      )}
      {active === 'History' && (
        <section>
          <h2>Decision history</h2>
          <label>
            Search recent evidence
            <input value={filter} onChange={(e) => search(e.target.value)} />
          </label>
          {d.evidence
            .filter((e) => JSON.stringify(e).toLowerCase().includes(filter.toLowerCase()))
            .map((e) => (
              <details key={e.id}>
                <summary>
                  <ChevronDown size={15} /> {e.operation} · {person(e.actor)} ·{' '}
                  {new Date(e.created).toLocaleString()}
                </summary>
                <p>{e.reason}</p>
                <small>{e.id}</small>
                {fields(e.fields, opts)}
                {fields(e.result, opts)}
              </details>
            ))}
          {!d.evidence.length && <p>No activity in your scope.</p>}
        </section>
      )}
    </>
  );
}
