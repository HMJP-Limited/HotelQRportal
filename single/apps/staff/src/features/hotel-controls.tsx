import { LodgingReports } from './lodging-reports.js';
import { reconcileOpening } from '../lib/opening';
import { turnover, workOptions } from '../lib/turnover.js';
import { bankCheck } from '../lib/bank-check';
import { ReasonField } from '@hotelqr/report-ui';
import { useState, useRef, type ReactNode } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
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

import {
  bookingOptions,
  bookingFields,
  type Data,
  type NightPrice,
  type State,
  options,
  label,
  words,
  tender,
} from '../lib/hotel-fields.js';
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
                <td key={j} data-label={head[j]}>
                  {x}
                </td>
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
  const [bank, setBank] = useState('');
  const day = f.days[6];
  const review: string[][] = [];
  for (const x of day.outlets) {
    if (
      !['closed', 'No trading'].includes(x.status) ||
      x.pending ||
      x.variance ||
      x.unmatched ||
      x.issues
    )
      review.push([
        x.name,
        x.status,
        x.pending +
          ' open · ' +
          x.unmatched +
          ' unmatched · ' +
          format(x.variance) +
          ' till difference · ' +
          x.issues +
          ' issues',
        'Outlet supervisor',
      ]);
  }
  if (!day.clear)
    review.push(['Day controls', day.day, 'Resolve holds and verify each outlet', 'Finance']);
  for (const x of f.management?.closingChecks ?? [])
    if (x.action !== 'Balanced')
      review.push(['Ledger', x.check, x.action + ' · ' + x.difference, 'Accountant']);
  for (const x of f.management?.dispatch ?? [])
    if (x.status !== 'delivered')
      review.push([
        'Webhooks · month to date',
        x.status,
        x.messages + ' deliveries · ' + x.attempts + ' attempts',
        'Integration support',
      ]);
  for (const [k, v] of Object.entries(f.checks))
    if (v) review.push(['Postings', k, String(v), 'Finance and inventory']);
  for (const x of f.drift)
    review.push([
      'Closed period',
      x.event,
      'Recheck posting against signed snapshot',
      'Accountant',
    ]);
  for (const x of f.exceptions)
    review.push([
      outlet(x.outlet),
      x.number,
      format(x.total - Number(x.paid)) + ' difference',
      'Shift supervisor',
    ]);
  return (
    <>
      <section>
        <details>
          <summary>
            Assigned discrepancies ·{' '}
            {d.controls.filter((x) => x.kind === 'CloseIssue' && x.data.state === 'Open').length}{' '}
            open
          </summary>
          {table(
            ['Day', 'Reference', 'Owner', 'Due', 'Status', 'Issue', 'Resolution'],
            d.controls
              .filter((x) => x.kind === 'CloseIssue')
              .map(({ data: x }) => [
                x.day,
                x.reference,
                x.owner,
                x.deadline,
                x.state === 'Open' && x.deadline < d.today ? 'Overdue' : x.state,
                x.evidence,
                x.resolution || '—',
              ]),
          )}
          <p>
            Use Assign reconciliation discrepancy to log a flag. Submit its resolution for
            independent approval before signing the affected day.
          </p>
        </details>
        <details>
          <summary>
            Reconciliation follow-up · {d.day} · {review.length} flags
          </summary>
          <p>
            Suggested reviewers for each exception. Check the source records before signing the day.
            Flags can refer to the same order.
          </p>
          {table(
            ['Area', 'Reference', 'Check', 'Suggested reviewer'],
            review,
            'No flags in the available controls.',
          )}
        </details>
        <details>
          <summary>Compare bank statement · {d.day}</summary>
          <p>
            Import one day of headerless CSV with reference and signed amount in major currency
            units. Positive amounts are receipts. Review suggestions here before recording
            exceptions.
          </p>
          <input
            type="file"
            accept=".csv,.txt"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              setBank(file && file.size <= 500000 ? await file.text() : '');
            }}
          />
          <textarea
            aria-label="Bank statement"
            value={bank}
            onChange={(e) => setBank(e.target.value)}
          />
          {bank && table(['Reference', 'Amount', 'Review'], bankCheck(bank, f.ledger))}
        </details>
        <details>
          <summary>Trial balance and financial position · {d.day}</summary>
          {f.management?.rollForward && <Opening key={d.day} ledger={f.management.rollForward} />}
          {table(
            ['Account', 'Class', 'Debit', 'Credit'],
            f.statement.map((x) => [
              x.account,
              x.category,
              format(Math.max(0, +x.balance)),
              format(Math.max(0, -x.balance)),
            ]),
          )}
          {table(
            ['Class', 'Balance'],
            ['Asset', 'Liability', 'Equity', 'Income', 'Expense', 'Unclassified'].map((k) => [
              k,
              format(
                f.statement
                  .filter((x) => x.category === k)
                  .reduce((s, x) => s + Number(x.balance), 0) *
                  (['Liability', 'Equity', 'Income'].includes(k) ? -1 : 1),
              ),
            ]),
          )}
        </details>
        {f.management && (
          <>
            <h2>Management accounts · {d.day}</h2>
            {(
              [
                [
                  'Close checklist · daily movement, suspense and account classification',
                  f.management.closingChecks ?? [],
                ],
                [
                  'Department profit · month to date versus previous month through same day',
                  f.management.priorComparison ?? [],
                ],
                [
                  'Daily trial balance · debit positive, credit negative',
                  f.management.rollForward ?? [],
                ],
                [
                  'Delivered dishes · daily line prices before order adjustments and recipe cost',
                  f.management.recipeCoverage ?? [],
                ],
                ['Month to date by department', f.management.profit],
                ['Payroll and departmental budgets', f.management.comparison ?? []],
                [
                  'Department movements · month to date · net changes',
                  f.management.movements ?? [],
                ],
                [
                  'Webhook deliveries · created this month through report date',
                  f.management.dispatch ?? [],
                ],
                ['Payroll ledger · last 12 months by posting location', f.management.payroll ?? []],
                ['Month to date cash flow by counter-account', f.management.cashflow ?? []],
                ['Prepaid expenses', f.management.prepayments ?? []],
                ['Invoices and scheduled payments', f.management.bills],
                ['Company invoice and credit note status', f.management.fiscal ?? []],
                ['Receivables and payables ageing', f.management.aging ?? []],
                ['Counterparty balances', f.management.counterparties ?? []],
                ['Trade ledger reconciliation', f.management.controls ?? []],
                ['Invoice payment and credit history', f.management.activity ?? []],
                ['Projected cash including overdue invoices', f.management.plan],
              ] as [string, Data[]][]
            ).map(([title, rows]) => (
              <details key={title} open={title.startsWith('Month')}>
                <summary>
                  {title} · {rows.length}
                </summary>
                {table(
                  Object.keys(rows[0] ?? {}).map(label),
                  rows.map((x) => Object.values(x)),
                )}
              </details>
            ))}
          </>
        )}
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

export function HotelControls({
  hotel,
  user,
  initialArea,
  initialAction,
}: {
  hotel: string;
  user: string;
  initialArea?: string;
  initialAction?: { kind: string; booking: string };
}) {
  const [date, setDate] = useState('');
  const [area, select] = useState(initialArea || '');
  const [kind, pick] = useState(initialAction?.kind || '');
  const [floor, setFloor] = useState('');
  const [filter, search] = useState('');
  const [nonce, reset] = useState(0);
  const [draftBooking, retainBooking] = useState<{ key: string; value: string }>();
  const [refundBooking, setRefundBooking] = useState('');
  const [amendQuote, review] = useState<{ price: NightPrice; quoteVersion: string }>();
  const [quote, setQuote] = useState<Data>({});
  const [arrival, arrive] = useState('');
  const [departure, depart] = useState('');
  const [guests, size] = useState('1');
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
  const start = arrival || result.data?.today || '';
  const end =
    departure || (start ? new Date(Date.parse(start) + 86400000).toISOString().slice(0, 10) : '');
  const nights = (Date.parse(end) - Date.parse(start)) / 86400000;
  const validDates =
    !!result.data &&
    start >= result.data.today &&
    nights > 0 &&
    nights <= 365 &&
    Number.isInteger(+guests) &&
    +guests >= 1 &&
    +guests <= 100;
  const availabilityKey = ['room-availability', hotel, user];
  const cache = useQueryClient();
  const availability = useQuery({
    queryKey: [...availabilityKey, start, end, guests],
    enabled: validDates && !!result.data?.forms.Hold && (!area || area === 'Reservations'),
    queryFn: ({ signal }) =>
      api<
        {
          room: string;
          number: string;
          type: string;
          plan: string;
          nightly: number;
          price?: NightPrice;
          quoteVersion: string;
        }[]
      >(url + '/availability?' + new URLSearchParams({ start, end, guests }), { signal }),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  const mutation = useMutation({
    onSettled: () => cache.invalidateQueries({ queryKey: availabilityKey }),
    onError: (error) => {
      if ('status' in error && error.status === 409) void result.refetch();
    },
    mutationFn: (body: string) =>
      api<{ message: string }>(url, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json' },
      }),
    onSuccess: async (r) => {
      key.current = { data: '', id: '' };
      setQuote({});
      review(undefined);
      setRefundBooking('');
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
      ...(d.reporting?.view || d.reporting?.register ? ['Reports'] : []),
      ...Object.values(d.forms).map((x) => x.area),
      ...(d.work.length ? ['Reservations'] : []),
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
  const breakdown = (price: NightPrice) => (
    <details>
      <summary>
        Review {price.lines.length} nights · v{price.revision}
      </summary>
      {price.requiresApproval && (
        <p>
          {price.approval ? 'Eligibility approved' : 'Enquiry and independent approval required'}
        </p>
      )}
      {price.lines.map((l) => (
        <p key={l.date}>
          <strong>
            {l.date} · {l.category} · {l.name}
          </strong>
          <br />
          {l.terms}
          <br />
          Room {format(l.base)} · Extra guests {format(l.supplement)} · Discount{' '}
          {format(l.discount)} · Fee {format(l.fee)} · Tax {price.taxBps / 100}%{' '}
          {price.inclusive ? 'included' : 'added'} {format(l.tax)} · Due {format(l.total)}
        </p>
      ))}
    </details>
  );
  const jobs = turnover(d.work, floor);
  const roomName = (s: string) => opts.room.get(s) || s;
  const person = (s: string) => opts.employee.get(s) || s;
  const waiting = d.queue.filter((t) => t.canDecide);
  const list = d.controls.filter((x) => x.kind === op);
  function input(name: string) {
    const type = ['start', 'end', 'day', 'deadline'].includes(name)
      ? 'date'
      : ['arrival', 'departure'].includes(name)
        ? 'time'
        : ['minutes', 'guests', 'hours', 'interval', 'capacity', 'years'].includes(name)
          ? 'number'
          : 'text';
    const money = [
      'actual',
      'agreedTotal',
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
    if (name === 'bookingRevision') return null;
    if (name === 'booking') {
      const eligible = bookingOptions(d, op);
      const key = op + d.day + nonce;
      const initial =
        draftBooking?.key === key
          ? draftBooking.value
          : op === 'Deposit'
            ? refundBooking
            : nonce === 0 && initialAction?.kind === op
              ? initialAction.booking
              : '';
      const stale = !!initial && !eligible.some((b) => b.id === initial);
      return (
        <label key={name}>
          Booking
          <select
            name="booking"
            required
            value={stale ? '' : initial}
            onChange={(e) => retainBooking({ key, value: e.target.value })}
          >
            <option disabled value="">
              {stale
                ? 'Booking changed · select the current version'
                : eligible.length
                  ? 'Select booking'
                  : 'No eligible bookings'}
            </option>

            {eligible.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      );
    }
    if (name === 'claimId')
      return (
        <label key={name}>
          Unverified transfer
          <select required name={name} defaultValue="">
            <option value="">Select claim</option>
            {d.night?.audit?.pending
              .filter((q) => q.eligible && !q.carried)
              .map((q) => (
                <option key={q.id} value={q.id}>
                  {q.reference} · {q.total} · {q.id.slice(-8)}
                </option>
              ))}
          </select>
        </label>
      );
    if (name === 'fingerprint' && ['Night', 'NightPost'].includes(op))
      return <input key={name} type="hidden" name={name} value={d.night?.key ?? ''} />;
    if (name === 'day' && op === 'Attendance')
      return (
        <label key={name}>
          Work date
          <input type="date" name="day" required max={d.today} defaultValue={d.today} />
        </label>
      );
    if (name === 'day') return <input key={name} type="hidden" name="day" value={d.day} />;
    if (name === 'version') return null;
    if (name === 'room' && form.fields.split(' ').includes('version')) {
      return (
        <label key={name}>
          Room
          <select name="room" required defaultValue="">
            <option disabled value="">
              Select…
            </option>
            {workOptions(d.work, opts.room).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      );
    }
    return (
      <label key={name}>
        {label(name)}
        {money ? ' · ' + d.currency : ''}
        {opts[name] ? (
          <select
            name={name}
            required
            defaultValue={['Hold', 'Enquiry'].includes(op) ? (quote[name] ?? '') : ''}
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
            defaultValue={['Hold', 'Enquiry'].includes(op) ? quote[name] : undefined}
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
      {active === 'Reports' && d.reporting && (
        <LodgingReports key={url + user} url={url} today={d.today} rights={d.reporting} />
      )}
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
            {(jobs.floors.length > 0 || floor) && (
              <section className="hc-turnover" aria-label="Turnover queue">
                <h2>Room turnover</h2>
                <label>
                  Floor
                  <select value={floor} onChange={(e) => setFloor(e.target.value)}>
                    <option value="">All floors</option>
                    {Array.from(new Set([...jobs.floors, ...(floor ? [floor] : [])])).map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <p role="status">{jobs.summary}</p>
                {table(
                  [
                    'Room',
                    'Floor',
                    'Category',
                    'Work',
                    'Age',
                    'Due in · hotel time',
                    'Preparation',
                    'Alerts',
                  ],
                  jobs.rows.map((w) => [
                    w.number,
                    w.floor,
                    w.category,
                    w.state,
                    w.age,
                    w.arrival,
                    w.setup,
                    <strong>{w.alerts}</strong>,
                  ]),
                  'No open jobs on this floor',
                )}
              </section>
            )}
            {!!d.folios?.length && (
              <>
                <h2>In-house folios</h2>
                {table(
                  [
                    'Room',
                    'Folio',
                    'Accommodation',
                    'Posted POS charges',
                    'Deposits',
                    'Due',
                    'Review',
                  ],
                  d.folios.map((f) => [
                    f.number,
                    f.reference,
                    format(f.base.accommodation),
                    f.charges.map((x) => (
                      <div key={x.number}>
                        {x.number} · {format(x.value)} {x.hold ? '· Review' : ''}
                      </div>
                    )),
                    format(f.base.paid),
                    format(f.due),
                    f.blocked ? 'Resolve postings' : 'Ready',
                  ]),
                )}
              </>
            )}
            {d.night && (
              <label className="hc-date">
                Review date
                <input
                  type="date"
                  value={d.day}
                  max={d.today}
                  disabled={pending}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                />
              </label>
            )}
            {d.night && (
              <details>
                <summary>
                  Night audit · {d.day} · {d.night.signed ? 'Signed' : 'Review'}
                </summary>
                <p>
                  Use the review date to check a finished day. Deposits and room receivables show
                  the net change.
                </p>
                {table(
                  ['Cash', 'Bank', 'Accommodation', 'POS to room', 'Deposits', 'Room receivables'],
                  [
                    [
                      d.night.cash,
                      d.night.bank,
                      d.night.room,
                      d.night.pos,
                      d.night.advances,
                      d.night.receivable,
                    ].map(format),
                  ],
                )}
                {d.night.audit && (
                  <>
                    {table(
                      [
                        'Room nights',
                        'Tax included in room totals',
                        'Company transfers',
                        'Applied advances',
                        'Open guest balances',
                      ],
                      [
                        [
                          d.night.audit.charges,
                          d.night.audit.tax,
                          d.night.audit.company,
                          d.night.audit.applied,
                          d.night.audit.balance,
                        ].map((n) => format(n)),
                      ],
                    )}
                    {d.night.audit.issues.map((x, i) => (
                      <p role="alert" key={i}>
                        {x}
                      </p>
                    ))}
                    {d.night.audit.missing.map((x) => (
                      <p key={x}>Room charge due · {x}</p>
                    ))}
                    {d.night.audit.pending.map((q) => (
                      <p key={q.id}>
                        {q.reference} · {q.method} {q.total} ·{' '}
                        {q.overdue
                          ? 'Overdue — escalate'
                          : q.carried
                            ? 'Carried without credit'
                            : 'Unverified'}{' '}
                        {q.due}
                      </p>
                    ))}
                  </>
                )}
                {d.night.signature && (
                  <p style={{ overflowWrap: 'anywhere' }}>
                    Signed {d.night.signature.at} · Approval {d.night.signature.ticket} · SHA-256{' '}
                    {d.night.signature.digest}
                  </p>
                )}
                {d.night.adjustments?.map((a) => (
                  <p key={a.source}>
                    Linked adjustment · {a.day} · {a.source} · {format(a.amount)}
                  </p>
                ))}
                {d.night.open.map((b) => (
                  <p key={b.reference}>Resolve arrival or departure · {b.reference}</p>
                ))}
                {table(
                  ['Reference', 'Debit', 'Credit', 'Amount'],
                  d.night.rows.map((x) => [x.ref, x.debit, x.credit, format(x.n)]),
                )}
              </details>
            )}
            <h2>Rooms and availability</h2>
            <p>
              Check external reservations separately. Occupied rooms can be booked after a known
              departure. Departure day is excluded.
            </p>
            {d.forms.Hold && (
              <>
                <div className="hc-quote">
                  <label>
                    Arrival
                    <input
                      type="date"
                      min={d.today}
                      value={start}
                      onChange={(e) => arrive(e.target.value)}
                    />
                  </label>
                  <label>
                    Departure
                    <input
                      type="date"
                      min={start}
                      value={end}
                      onChange={(e) => depart(e.target.value)}
                    />
                  </label>
                  <label>
                    Guests
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={guests}
                      onChange={(e) => size(e.target.value)}
                    />
                  </label>
                </div>
                {!validDates ? (
                  <p>Choose 1 to 365 nights and 1 to 100 guests.</p>
                ) : availability.error ? (
                  <p role="alert">
                    Availability could not be verified.{' '}
                    <button type="button" onClick={() => availability.refetch()}>
                      Retry
                    </button>
                  </p>
                ) : availability.isPaused ? (
                  <p role="status">Reconnect to verify availability.</p>
                ) : !availability.data ? (
                  <p role="status">Checking availability…</p>
                ) : (
                  table(
                    [
                      'Available',
                      'Type',
                      'Rate plan',
                      'Nightly breakdown',
                      nights + ' nights',
                      'Reservation',
                    ],
                    availability.data.map((r) => [
                      r.number,
                      r.type,
                      r.plan,
                      r.price ? breakdown(r.price) : format(r.nightly),
                      format(r.price?.total ?? r.nightly * nights),
                      <button
                        type="button"
                        onClick={() => {
                          setQuote({
                            quoteVersion: r.quoteVersion,
                            room: r.room,
                            plan: r.plan,
                            start,
                            end,
                            guests,
                            minutes: '15',
                          });
                          pick(r.price?.requiresApproval ? 'Enquiry' : 'Hold');

                          reset((x) => x + 1);
                          requestAnimationFrame(() =>
                            document
                              .querySelector<HTMLInputElement>('input[name="reference"]')
                              ?.focus(),
                          );
                        }}
                      >
                        {r.price?.requiresApproval ? 'Prepare enquiry' : 'Prepare hold'}
                      </button>,
                    ]),
                    'No matching rooms and rates. Check dates, capacity and room setup.',
                  )
                )}
              </>
            )}
            {table(
              ['Room', 'Type', 'Occupancy', 'Locked nights', 'Housekeeping', 'Assigned to'],
              d.rooms.map((r) => {
                const work = d.work.find((x) => x.room === r.id);
                return [
                  r.number,
                  d.controls.find((x) => x.kind === 'RoomType' && x.code === r.id)?.data.type ||
                    '—',
                  d.controls.some(
                    (x) =>
                      x.kind === 'RoomBlock' &&
                      x.code === r.id &&
                      x.data.condition === 'Maintenance',
                  )
                    ? 'Maintenance'
                    : r.occupied
                      ? 'Occupied'
                      : 'No active stay',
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
                  work?.worker ? person(work.worker) : '—',
                ];
              }),
            )}
          </section>
          {!!d.bookings.length && (
            <details open>
              <summary>Local bookings · {d.bookings.length}</summary>
              {table(
                [
                  'Reference / source',
                  'Room / guests',
                  'Dates',
                  'Status',
                  'Nightly / total',
                  'Advance',
                  'Terms / staff',
                  'History',
                ],
                d.bookings.map((b) => [
                  <>
                    {b.reference}
                    <br />
                    {b.source}
                    {b.contactRef && <div>Contact ID · {b.contactRef}</div>}
                  </>,
                  <>
                    {roomName(b.room)}
                    <br />
                    {b.partySize ?? '—'} guests
                  </>,
                  b.arrival + ' → ' + b.departure,
                  b.state === 'Enquiry'
                    ? 'Enquiry · no room held'
                    : b.state +
                      (b.state === 'Held' ? ' until ' + new Date(b.expires).toLocaleString() : ''),
                  <>
                    {b.price ? breakdown(b.price) : format(b.nightly)}
                    <br />
                    {format(
                      b.total ??
                        b.nightly * ((Date.parse(b.departure) - Date.parse(b.arrival)) / 86400000),
                    )}{' '}
                    total
                  </>,
                  <>
                    {format(b.deposit)}
                    {b.financePending ? (
                      <div>Finance review pending</div>
                    ) : (
                      Number(b.deposit) > 0 &&
                      b.state === 'Confirmed' && (
                        <div>
                          {d.forms.Deposit ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundBooking(b.id);
                                pick('Deposit');
                                reset((x) => x + 1);
                                requestAnimationFrame(() =>
                                  document
                                    .querySelector<HTMLSelectElement>('select[name="booking"]')
                                    ?.focus(),
                                );
                              }}
                            >
                              Review advance
                            </button>
                          ) : (
                            'Refer refunds to finance'
                          )}
                        </div>
                      )
                    )}
                  </>,
                  <>
                    {b.termsRef || '—'}
                    <br />
                    {b.responsible || '—'}
                  </>,
                  <details>
                    <summary>Activity</summary>
                    {d.evidence
                      .filter(
                        (e) =>
                          e.id === b.id || e.fields?.booking === b.id || e.result?.booking === b.id,
                      )
                      .map((e) => (
                        <p key={e.id}>
                          {new Date(e.created).toLocaleString()} · {e.operation} · {person(e.actor)}{' '}
                          · {e.reason}
                        </p>
                      ))}
                    <small>Recent activity within your access.</small>
                  </details>,
                ]),
              )}
            </details>
          )}
        </>
      )}
      {active === 'Governance' && (
        <>
          {d.forms.Pilot && (
            <>
              <h3>Operational evidence · {d.today.slice(0, 7)}</h3>
              {table(
                ['Check', 'Date', 'Result', 'Reference'],
                d.controls
                  .filter((x) => ['Pilot', 'AccessMonth', 'RestoreTest'].includes(x.kind))
                  .map((x) => [
                    d.forms[x.kind]?.title + (x.data.build ? ' · ' + x.data.build : ''),
                    x.data.checked,
                    x.data.outcome,
                    x.data.evidence,
                  ]),
              )}
              {d.forms.AccessMonth &&
                !d.controls.some(
                  (x) => x.kind === 'AccessMonth' && x.code === d.today.slice(0, 7),
                ) && <p>Monthly access review due.</p>}
            </>
          )}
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
                  setRefundBooking('');
                  pick(e.target.value);
                  say('');
                  mutation.reset();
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
            onChange={(e) => {
              if (['room', 'plan', 'start', 'end', 'guests', 'booking'].includes(e.target.name))
                review(undefined);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const values = Object.fromEntries(
                form.fields.split(' ').map((k) => [k, String(data.get(k) ?? '')]),
              );
              if (op === 'Amend' && amendQuote) values.quoteVersion = amendQuote.quoteVersion;
              if (op === 'Hold' && quote.quoteVersion) values.quoteVersion = quote.quoteVersion;
              if (op === 'Daily')
                values.counts = JSON.stringify(
                  d.finance?.days[6].outlets.map((x) => ({
                    outlet: x.outlet,
                    ...Object.fromEntries(tender.map((t) => [t, data.get(x.outlet + t)])),
                  })),
                );
              send(op, bookingFields(values), String(data.get('reason')));
            }}
          >
            {form.fields.split(' ').map(input)}
            <label className="hc-full">
              Reason or supporting note
              <ReasonField
                category="review"
                name="reason"
                required
                minLength={5}
                maxLength={300}
                placeholder="Explain this decision without including private credentials"
              />
            </label>
            {op === 'Amend' && (
              <div>
                <button
                  type="button"
                  onClick={async (e) => {
                    const data = new FormData(e.currentTarget.form!);
                    const query = new URLSearchParams();
                    for (const k of ['room', 'plan', 'start', 'end', 'guests'])
                      query.set(k, String(data.get(k) ?? ''));
                    review(undefined);
                    try {
                      review(
                        await api<{ price: NightPrice; quoteVersion: string }>(
                          url + '/quotation?' + query,
                        ),
                      );
                    } catch (error) {
                      say(String(error));
                    }
                  }}
                >
                  Review replacement price
                </button>
                {amendQuote && (
                  <>
                    <strong>{format(amendQuote.price.total)} total</strong>
                    {breakdown(amendQuote.price)}
                    <p>Price only. Availability is checked again on submission.</p>
                  </>
                )}
              </div>
            )}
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
                    <ReasonField
                      category="review"
                      required
                      name="reason"
                      minLength={5}
                      maxLength={300}
                    />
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

function Opening({ ledger }: { ledger: Record<string, string>[] }) {
  const [text, update] = useState('');
  const result = () => {
    try {
      const rows = reconcileOpening(text, ledger);
      return (
        <>
          <p role="status">
            {rows.filter((x) => x.issue !== 'Matched').length} exceptions · {rows.length} accounts
          </p>
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Opening variance</th>
                <th>Check</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.account}>
                  <td>{x.account}</td>
                  <td>{x.variance}</td>
                  <td>{x.issue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    } catch (e) {
      return <p role="alert">{(e as Error).message}</p>;
    }
  };
  return (
    <details>
      <summary>Import a trial balance for opening checks</summary>
      <p>
        Use the previous signed close. CSV or tab-separated, one row per account. Enter zero on the
        unused side. This preview makes no postings.
      </p>
      <input
        aria-label="Opening balance file"
        type="file"
        accept=".csv,.tsv"
        onChange={async (e) => {
          const f = e.currentTarget.files?.[0];
          update('');
          if (f && f.size <= 1000000) update(await f.text());
          else if (f) update('File too large');
        }}
      />
      <textarea
        aria-label="Opening balance rows"
        value={text}
        onChange={(e) => update(e.target.value)}
        placeholder={'Account,Debit,Credit\nBank,100,0\nEquity,0,100'}
      />
      {text && result()}
    </details>
  );
}
