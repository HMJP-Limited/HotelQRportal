import { OperationsReview, type Check } from './operations-review.js';
import { Health } from './terminal-health.js';
import { currentUser } from '../lib/auth.js';
import { Review, SplitReview } from './supervision.js';
import { DutyWork, type Duty } from './duty-work.js';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, ClipboardCheck, Printer, RefreshCw, Plus, ArrowUpRight } from 'lucide-react';
import { api } from '../lib/api.js';
import './hotel-operations.css';
type Person = { id: string; name: string };
type Case = {
  id: string;
  subject: string;
  category: string;
  source: string;
  state: string;
  revision: number;
  amount: number | null;
  due: string;
  author: string;
  handler: string;
  assignee: string;
  backup: string;
  relief: string;
  creator: string;
  history: { action: string; assigned: string; by: string; at: string; note: string }[];
};
type Signal = {
  source: string;
  subject: string;
  category: string;
  detail: string;
  urgent?: boolean;
};
type Editor = { action: string; job?: Case; signal?: Signal };
type Board = {
  checks?: Check[];
  duty?: Duty;
  owner: boolean;
  rights: string[];
  day: string;
  today: string;
  label: string;
  now: string;
  start: string;
  end: string;
  hotel: { name: string; timeZone: string; baseCurrency: string };
  queue: Case[];
  people: Person[];
  limits: { category: string; maximum: number }[];
  rooms?: {
    number: string;
    readiness: string;
    inspection: string;
    blocked: boolean;
    occupied: boolean;
    arrival: boolean;
    departure: boolean;
    latest: string;
  }[];
  breakfast?: {
    number: string;
    updated: string;
    entries: { status: string; mode: string; extras: number; pending: string }[] | null;
  }[];
  movement?: { at: string; location: string; product: string; kind: string; units: number }[];
  trend?: { category: string; opened: number; returned: number; verified: number }[];
  variances?: {
    at: string;
    shift_id: string;
    phase: string;
    sku: string;
    product: string;
    location: string;
    difference: string;
  }[];
  stock?: {
    id: string;
    location: string;
    product: string;
    available: number;
    minimum: number;
    updated: string;
  }[];
  terminals?: { id: string; name: string; version: string; seen: string; status: string }[];
  service?: {
    tickets: {
      id: string;
      number: string;
      origin: string;
      destination: string;
      stage: string;
      waiting: string;
      accepted: string;
      print: string;
    }[];
    requests: {
      id: string;
      type: string;
      status: string;
      createdAt: string;
      escalatedAt: string;
      serviceTeam: string;
    }[];
    rota: {
      id: string;
      userId: string;
      role: string;
      origin: string;
      user: Person;
      outlet?: { nameI18n: { en: string } };
      startsAt: string;
      endsAt: string;
      extensions: unknown[];
    }[];
  };
  sales?: {
    matching?: {
      method: string;
      payments: number;
      unmatched: number;
      expected: number;
      matched: number;
    }[];
    totals: { sales: number; net: number; outstanding: number; refunded: number };
    bills: {
      number: string;
      origin: string;
      orderedBy?: string | null;
      split: boolean;
      lines: string[];
      amount: number;
      due: number;
      parts?: { outlet: string; staff: string; code: string; net: number; due: number }[];
    }[];
    receipts: { number: string; at: string; method: string; amount: number; collector: string }[];
    tills: {
      registerName: string;
      expectedMinor: number | null;
      countedMinor: number | null;
      closedAt: string;
    }[];
  } | null;
};
const categories = ['Handover', 'Service', 'Stock', 'Rooms', 'Equipment', 'Settlement'];
function Table({ headers, rows }: { headers: string; rows: ReactNode[][] }) {
  return rows.length ? (
    <div className="ho-scroll">
      <table>
        <thead>
          <tr>
            {headers.split('|').map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="ho-empty">No matching records</p>
  );
}
export function HotelOperations({ property, user }: { property: string; user: string }) {
  const [order, selectOrder] = useState('');
  const [tab, go] = useState('Brief'),
    [day, date] = useState(''),
    [search, find] = useState(''),
    [editor, edit] = useState<Editor>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [filter, show] = useState('Open');
  const base = '/api/v1/staff/hotel-operations/' + property;
  const q = useQuery({
    queryKey: ['hotel-operations', property, user, day],
    queryFn: () => api<Board>(base + (day ? '?period=day&day=' + day : '')),
    refetchInterval: editor ? false : 60000,
    retry: false,
    gcTime: 0,
  });
  const d = q.data;
  function open(e: Editor) {
    fail('');
    edit(e);
  }
  async function save(form: HTMLFormElement, e: Editor) {
    if (busy) return;
    const f = new FormData(form),
      value = (k: string) => String(f.get(k) || ''),
      action = e.action;
    const assign =
      action === 'Open' || action === 'Assign'
        ? {
            assignee: value('staff'),
            backup: value('backup') || null,
            due: new Date(Date.now() + Number(value('minutes')) * 60000).toISOString(),
          }
        : {};
    const args =
      action === 'Open'
        ? {
            id: value('id'),
            category: value('category'),
            subject: value('subject'),
            source: e.signal?.source || value('id'),
            amount: value('amount') ? Math.round(Number(value('amount')) * 100) : null,
          }
        : action === 'Limit'
          ? { category: value('category'), maximum: Math.round(Number(value('maximum')) * 100) }
          : { id: e.job?.id, revision: e.job?.revision };
    wait(true);
    fail('');
    try {
      await api(base, {
        method: 'POST',
        body: JSON.stringify({ action, note: value('note'), ...args, ...assign }),
      });
      edit(undefined);
      go('Follow-ups');
      show('Open');
      find('');
      await q.refetch();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save. Refresh and retry.');
    } finally {
      wait(false);
    }
  }
  if (!d || q.isError)
    return (
      <div className="ho">
        {q.isError ? (
          <button onClick={() => void q.refetch()}>Dashboard unavailable · Retry</button>
        ) : (
          'Opening hotel operations…'
        )}
      </div>
    );
  const zone = d.hotel.timeZone,
    now = Date.parse(d.now),
    can = (s: string) => d.rights.includes(s),
    money = (n: number) =>
      new Intl.NumberFormat('en-NG', { style: 'currency', currency: d.hotel.baseCurrency }).format(
        n / 100,
      ),
    time = (s: string) =>
      s
        ? new Date(s).toLocaleString('en-GB', {
            timeZone: zone,
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'Unknown';
  const minutes = (s: string) => Math.max(0, Math.floor((now - Date.parse(s)) / 60000));
  const cases = d.queue.filter((c) => !['Verified', 'Rejected'].includes(c.state)),
    late = cases.filter((c) => Date.parse(c.due) < now);
  const signals: Signal[] = [];
  const low = d.stock?.filter((s) => s.available <= s.minimum) ?? [];
  for (const s of low)
    signals.push({
      source: 'stock/' + s.id,
      category: 'Stock',
      subject: s.product + ' · ' + s.location,
      detail: s.available + ' available · minimum ' + s.minimum,
      urgent: s.available <= 0,
    });
  for (const s of d.terminals ?? [])
    if (!s.seen || minutes(s.seen) >= 5)
      signals.push({
        source: 'device/' + s.id,
        category: 'Equipment',
        subject: s.name + ' · offline check',
        detail: 'Last seen ' + time(s.seen),
        urgent: true,
      });
  const rooms = d.rooms ?? [],
    ledger = rooms.some((r) => r.latest),
    ready = rooms.filter(
      (r) => r.arrival && !r.blocked && r.readiness === 'Released' && !r.occupied,
    ),
    arrivals = rooms.filter((r) => r.arrival && !r.occupied);
  if (d.rooms && !ledger)
    signals.push({
      source: 'ledger',
      category: 'Rooms',
      subject: 'Verify room occupancy',
      detail: 'No local stay records · confirm with reception',
      urgent: true,
    });
  for (const r of rooms)
    if (r.blocked || (arrivals.includes(r) && !ready.includes(r)))
      signals.push({
        source: 'room/' + r.number,
        category: 'Rooms',
        subject: 'Room ' + r.number,
        detail: r.blocked ? 'Maintenance block' : 'Arrival · ' + r.readiness,
        urgent: r.arrival,
      });
  const tickets = d.service?.tickets ?? [],
    delays = tickets.filter(
      (t) => t.stage === 'waiting' && (!t.waiting || minutes(t.waiting) >= 5),
    );
  for (const t of delays)
    signals.push({
      source: 'ticket/' + t.id,
      category: 'Service',
      subject: t.number + ' · ' + t.origin + ' → ' + t.destination,
      detail: t.waiting ? minutes(t.waiting) + ' min waiting' : 'Missing timestamp',
      urgent: !t.waiting || minutes(t.waiting) >= 10,
    });
  for (const t of tickets)
    if (t.print === 'failed' || t.stage === 'issue')
      signals.push({
        source: 'issue/' + t.id,
        category: 'Equipment',
        subject: 'Check ticket ' + t.number,
        detail: t.stage + ' · print ' + t.print,
        urgent: true,
      });
  for (const r of d.service?.requests ?? [])
    signals.push({
      source: 'request/' + r.id,
      category: 'Service',
      subject: r.type + ' · ' + (r.serviceTeam || 'Unassigned'),
      detail: minutes(r.createdAt) + ' min · ' + r.status,
      urgent: !!r.escalatedAt,
    });
  const rota = d.service?.rota ?? [],
    logged = (s: (typeof rota)[number]) =>
      rota.find(
        (t) =>
          t.userId === s.userId &&
          t.origin === 'staff_login' &&
          Date.parse(t.startsAt) < Date.parse(s.endsAt) &&
          Date.parse(t.endsAt) > Date.parse(s.startsAt),
      );
  for (const r of rota)
    if (
      r.origin === 'roster' &&
      Date.parse(r.startsAt) < now &&
      !logged(r) &&
      Date.parse(r.endsAt) > now
    )
      signals.push({
        source: 'shift/' + r.id,
        category: 'Handover',
        subject: r.user.name + ' · verify cover',
        detail: 'No matching login since ' + time(r.startsAt),
        urgent: true,
      });
  const sales = d.sales;
  for (const t of sales?.tills ?? [])
    if (
      t.closedAt &&
      t.expectedMinor != null &&
      t.countedMinor != null &&
      t.expectedMinor !== t.countedMinor
    )
      signals.push({
        source: 'till/' + t.registerName + '/' + t.closedAt,
        category: 'Settlement',
        subject: 'Till variance · ' + t.registerName,
        detail: money(t.countedMinor - t.expectedMinor),
        urgent: true,
      });
  for (const v of d.variances ?? [])
    signals.push({
      category: 'Stock',
      subject: v.location + ' · ' + v.product,
      source: 'count:' + v.shift_id + ':' + v.phase + ':' + v.sku,
      detail: v.phase + ' difference ' + v.difference,
      urgent: true,
    });
  for (const m of sales?.matching ?? [])
    if (m.expected !== m.matched)
      signals.push({
        category: 'Settlement',
        subject: 'Matched payments · ' + m.method,
        source: 'match:' + d.start + ':' + m.method,
        detail: 'Difference ' + money(m.expected - m.matched),
        urgent: true,
      });
  const match = (...v: unknown[]) =>
    v.join(' ').toLowerCase().includes(search.trim().toLowerCase());
  const me = currentUser();
  const roles =
    me?.roles.filter(
      (r) =>
        r.propertyId === property &&
        ['supervisor', 'hotel_manager', 'property_admin', 'group_admin'].includes(r.role),
    ) ?? [];
  const lead = roles.some((r) => !r.outletId);
  const split =
    roles.length > 0 ||
    me?.grants?.some((g) => g.propertyId === property && g.tasks.includes('duty.splits'));
  const reviews = lead ? ['Shift checks', 'Stock witness', 'Order issues'] : [];
  const inspect = (number: string, view: string) => {
    selectOrder(number);
    jump(view);
  };
  const tabs = [
    'Brief',
    ...(d.checks ? ['Cross-shift review'] : []),
    'Follow-ups',
    ...reviews,
    ...(split ? ['Split review'] : []),
    ...(d.rooms ? ['Rooms'] : []),
    ...(d.breakfast ? ['Breakfast'] : []),
    ...(can('sales') ? ['Sales & cash'] : []),
    ...(d.service ? ['People & service'] : []),
    ...(d.stock ? ['Stock & devices'] : []),
  ];
  const meals = d.breakfast?.flatMap((b) => b.entries ?? []) ?? [];
  const response = tickets
    .filter((t) => t.accepted && t.waiting)
    .map((t) => (Date.parse(t.accepted) - Date.parse(t.waiting)) / 60000)
    .filter((n) => n >= 0)
    .sort((a, b) => a - b);
  const p90 = response[Math.ceil(response.length * 0.9) - 1];
  const link = (path: string, title: string) => (
    <a href={path + '?propertyId=' + property}>
      {title}
      <ArrowUpRight size={15} />
    </a>
  );
  const list = cases.filter((c) => c.assignee === user || c.backup === user);
  function jump(t: string) {
    find('');
    go(t);
  }
  return (
    <main className="ho">
      <header>
        <div>
          <small>
            {d.hotel.name} · {zone}
          </small>
          <h1>
            <Building2 />{' '}
            {d.duty?.supervisor
              ? 'Supervisor duty dashboard'
              : d.duty?.keeper
                ? 'Stock Keeper dashboard'
                : d.rights.length
                  ? 'Hotel Operations Dashboard'
                  : 'My follow-ups'}
          </h1>
          <span>
            {d.label} · {time(d.start)} – {time(d.end)} · Updated {time(d.now)}
          </span>
        </div>
        <div className="ho-actions">
          <button aria-pressed={!day} onClick={() => date('')}>
            Current shift
          </button>
          <button aria-pressed={day === d.today} onClick={() => date(d.today)}>
            Today
          </button>
          <input
            aria-label="Calendar day"
            type="date"
            max={d.today}
            value={day}
            onChange={(e) => date(e.target.value)}
          />
          <button aria-label="Refresh" onClick={() => void q.refetch()}>
            <RefreshCw size={16} />
          </button>
          <button onClick={() => window.print()}>
            <Printer size={16} /> Print{' '}
            {tab === 'Breakfast' ? 'breakfast' : tab === 'Brief' ? 'brief' : 'view'}
          </button>
        </div>
      </header>
      <nav aria-label="Operations views">
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => inspect('', t)}>
            {t === 'Brief' && d.duty ? 'Duty worklist' : t}
            {t === 'Follow-ups' ? ' · ' + cases.length : ''}
          </button>
        ))}
      </nav>
      {(lead || d.duty?.supervisor) && <Health user={user} at={q.dataUpdatedAt} />}
      {reviews.includes(tab) ? (
        <Review
          key={property + user + tab + order}
          tab={tab}
          initial={order}
          time={time}
          reload={() => void q.refetch()}
          property={property}
        />
      ) : tab === 'Split review' && split ? (
        <SplitReview
          key={property + order}
          initial={order}
          property={property}
          report={lead ? (n) => inspect(n, 'Order issues') : undefined}
        />
      ) : (
        <div className="ho-tools">
          <input
            type="search"
            aria-label="Search this view"
            placeholder={
              tab === 'Cross-shift review'
                ? 'Search record, review or assignee'
                : 'Search this view'
            }
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          {can('coordinate') && (
            <button className="primary" onClick={() => open({ action: 'Open' })}>
              <Plus size={16} />
              New follow-up
            </button>
          )}
          {d.owner && <button onClick={() => open({ action: 'Limit' })}>Approval limits</button>}
        </div>
      )}
      {tab === 'Cross-shift review' && d.checks && (
        <OperationsReview
          key={property + user}
          rows={d.checks}
          search={search}
          time={time}
          assign={can('coordinate') ? (r) => open({ action: 'Open', signal: r }) : undefined}
          inspect={split ? (n) => inspect(n, 'Split review') : undefined}
          handler={(r) => cases.find((c) => c.source === r.source)?.handler}
          follow={(r) => {
            jump('Follow-ups');
            show('Open');
            find(cases.find((c) => c.source === r.source)?.subject ?? r.subject);
          }}
        />
      )}
      {tab === 'Brief' && d.duty && (
        <DutyWork
          key={property + user + day}
          data={d.duty}
          inspect={split ? (n) => inspect(n, 'Split review') : undefined}
          report={lead ? (n) => inspect(n, 'Order issues') : undefined}
          time={time}
          search={search}
          property={property}
          assign={
            can('coordinate')
              ? (r) =>
                  open({
                    action: 'Open',
                    signal: {
                      category: [
                        'Availability',
                        'Deliveries',
                        'Expiry',
                        'Losses',
                        'Variance',
                        'Counts',
                        'Deductions',
                        'Locations',
                      ].includes(r.area)
                        ? 'Stock'
                        : r.area === 'Settlement'
                          ? 'Settlement'
                          : r.area === 'Handover'
                            ? 'Handover'
                            : 'Service',
                      subject: (r.area + ' · ' + r.ref + ' · ' + r.site).slice(0, 200),
                      source: (
                        'duty/' +
                        r.area +
                        '/' +
                        r.site +
                        '/' +
                        r.ref +
                        '/' +
                        (r.at ?? '')
                      ).slice(0, 180),
                      detail: r.action + ' · ' + r.detail,
                      urgent: r.urgent,
                    },
                  })
              : undefined
          }
        />
      )}
      {tab === 'Brief' && (
        <>
          <div className="ho-cards">
            {[
              [late.length, 'Overdue actions', 'Follow-ups'],
              ...(d.service ? [[delays.length, 'Waiting ≥ 5 min', 'People & service']] : []),
              ...(d.stock
                ? [[low.filter((s) => s.available <= 0).length, 'Zero or below', 'Stock & devices']]
                : []),
              ...(d.rooms
                ? [
                    [
                      ledger
                        ? rooms.filter((r) => r.occupied).length + ' / ' + rooms.length
                        : 'Unverified',
                      'Occupied · stay ledger',
                      'Rooms',
                    ],
                  ]
                : []),
              ...(sales ? [[money(sales.totals.outstanding), 'Outstanding', 'Sales & cash']] : []),
            ].map(([v, title, t]) => (
              <button key={title} onClick={() => jump(String(t))}>
                <span>{title}</span>
                <strong>{v}</strong>
              </button>
            ))}
          </div>
          <section>
            <h2>
              Duty handover <small>{list.length} assigned to you</small>
            </h2>
            {cases.length ? (
              <Table
                headers="Next action|Owner|Due|Status"
                rows={cases
                  .filter((c) => !search || match(c.subject, c.handler))
                  .slice(0, 6)
                  .map((c) => [
                    c.subject,
                    c.handler,
                    time(c.due),
                    late.includes(c) ? 'Overdue' : c.state,
                  ])}
              />
            ) : (
              <p>No outstanding follow-ups.</p>
            )}
            {sales && (
              <p>
                Sales {money(sales.totals.sales)} · Net collected {money(sales.totals.net)} ·
                Refunds {money(sales.totals.refunded)}
              </p>
            )}
            {d.service && (
              <p>
                Split response (90th percentile){' '}
                {p90 == null ? 'unavailable' : Math.ceil(p90) + ' min'} ·{' '}
                {d.service.requests.length} open guest requests
              </p>
            )}
            {d.stock && (
              <p>
                {low.length} at or below minimum · {d.variances?.length ?? 0} count differences
              </p>
            )}
            <div className="ho-print-brief">
              <h3>
                Handover · {cases.length} open actions ·{' '}
                {search ? 'filtered list' : 'up to six shown'}
              </h3>
              <p>
                {signals.length} live exceptions · {signals.filter((s) => s.urgent).length} urgent ·{' '}
                {
                  signals.filter((s) => s.urgent && !cases.some((c) => c.source === s.source))
                    .length
                }{' '}
                urgent without an owner
              </p>
              {d.rooms && (
                <p>
                  Arrivals pending {arrivals.length} · Ready {ledger ? ready.length : 'Unverified'}{' '}
                  · Maintenance blocks {rooms.filter((r) => r.blocked).length}
                </p>
              )}
              {d.breakfast && (
                <p>
                  Breakfast entries {meals.length} · Awaiting approval{' '}
                  {meals.filter((e) => e.pending === 'true').length}
                </p>
              )}
              <p>Review the full exception list on the dashboard before accepting handover.</p>
              <p>Decisions required _____________________________________________________</p>
              <p>Outgoing ___________________ Incoming ___________________ Time __________</p>
            </div>
            <button onClick={() => jump('Follow-ups')}>Review all follow-ups</button>
          </section>
          {!!d.rights.length && (
            <section className="ho-signals">
              <h2>
                Needs attention <small>Live exceptions carry across shifts</small>
              </h2>
              <Table
                headers="Priority|Source|Exception|Next step"
                rows={signals
                  .sort((a, b) => Number(b.urgent) - Number(a.urgent))
                  .filter((s) => match(s.subject, s.category, s.detail))
                  .map((s) => {
                    const task = cases.find((c) => c.source === s.source);
                    return [
                      <b className={s.urgent ? 'urgent' : ''}>{s.urgent ? 'Now' : 'Review'}</b>,
                      s.category,
                      <>
                        {s.subject}
                        <small>{s.detail}</small>
                      </>,
                      task ? (
                        <button
                          onClick={() => {
                            jump('Follow-ups');
                            find(task.subject);
                          }}
                        >
                          {task.handler}
                        </button>
                      ) : can('coordinate') ? (
                        <button onClick={() => open({ action: 'Open', signal: s })}>Assign</button>
                      ) : (
                        'Unassigned'
                      ),
                    ];
                  })}
              />
            </section>
          )}
        </>
      )}
      {tab === 'Follow-ups' && (
        <section>
          {!!d.trend?.length && (
            <>
              <h3>Last seven days · activity</h3>
              <Table
                headers="Team area|Opened|Returned|Verified"
                rows={d.trend.map((t) => [t.category, t.opened, t.returned, t.verified])}
              />
            </>
          )}
          <h2>
            Follow-ups <small>Live queue · completed history by selected period</small>
          </h2>
          <div className="ho-actions">
            {['Open', 'Mine', 'Overdue', 'History'].map((k) => (
              <button key={k} aria-pressed={filter === k} onClick={() => show(k)}>
                {k}
              </button>
            ))}
          </div>
          {d.queue
            .filter(
              (c) =>
                (filter === 'Mine'
                  ? list.includes(c)
                  : filter === 'Overdue'
                    ? late.includes(c)
                    : filter === 'History'
                      ? !cases.includes(c)
                      : cases.includes(c)) && match(c.subject, c.handler, c.category, c.state),
            )
            .map((c) => {
              const pending = c.amount != null && !c.history.some((h) => h.action === 'Approve'),
                mine =
                  c.assignee === user ||
                  (c.backup === user && (late.includes(c) || c.state === 'Escalated')),
                boss = can('coordinate'),
                limit = d.limits.find((l) => l.category === c.category)?.maximum ?? 0;
              const actions = [
                ...(mine || boss ? ['Note', 'Escalate'] : []),
                ...(boss ? ['Assign'] : []),
                ...(mine && ['Open', 'Escalated'].includes(c.state) ? ['Accept'] : []),
                ...(mine && !pending && c.state === 'Accepted' ? ['Complete'] : []),
                ...(boss && c.state === 'Completed'
                  ? ['Return', ...(c.assignee !== user ? ['Verify'] : [])]
                  : []),
                ...(pending &&
                can('decide') &&
                ![c.author, c.assignee, c.backup].includes(user) &&
                (d.owner || limit >= c.amount!)
                  ? ['Approve', 'Reject']
                  : []),
              ];
              return (
                <article key={c.id}>
                  <small>
                    {c.category} · {c.state} · {time(c.due)} {late.includes(c) && ' · Overdue'}
                  </small>
                  <h3>{c.subject}</h3>
                  <p>
                    {c.handler} {c.relief && ' · Relief ' + c.relief} · Raised by {c.creator}
                  </p>
                  {c.amount != null && (
                    <p>
                      {money(c.amount)} ·{' '}
                      {pending
                        ? 'Independent decision required'
                        : c.state === 'Rejected'
                          ? 'Rejected'
                          : 'Approved'}{' '}
                      · No financial posting
                    </p>
                  )}
                  <p>{c.history.at(-1)?.note}</p>
                  <details>
                    <summary>Activity · {c.history.length}</summary>
                    {c.history.map((h, i) => (
                      <p key={i}>
                        {time(h.at)} · {h.by} · {h.action} → {h.assigned} · {h.note}
                      </p>
                    ))}
                  </details>
                  {cases.includes(c) && (
                    <div className="ho-actions">
                      {actions.map((action) => (
                        <button key={action} onClick={() => open({ action, job: c })}>
                          {action}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          {!cases.length && filter === 'Open' && <p>No open follow-ups</p>}
        </section>
      )}
      {tab === 'Rooms' && (
        <section>
          <h2>Room readiness · live today</h2>
          <p>
            {ledger
              ? 'Stay ledger · latest update ' +
                time(
                  rooms
                    .map((r) => r.latest)
                    .filter(Boolean)
                    .sort()
                    .at(-1)!,
                )
              : 'Occupancy unverified · reconcile with reception.'}{' '}
            ·{' '}
            {arrivals.length
              ? ready.length + ' of ' + arrivals.length + ' due arrivals released'
              : 'No pending arrivals recorded'}
          </p>
          <Table
            headers="Room|Stay ledger|Today|Readiness|Work updated"
            rows={rooms
              .filter((r) =>
                match(
                  r.number,
                  r.readiness,
                  r.blocked ? 'maintenance' : '',
                  r.arrival ? 'arrival' : '',
                  r.departure ? 'departure' : '',
                ),
              )
              .map((r) => [
                r.number,
                !ledger ? 'Unverified' : r.occupied ? 'Occupied' : 'No open stay',
                [r.arrival ? 'Arrival' : '', r.departure ? 'Departure' : '']
                  .filter(Boolean)
                  .join(' · ') || '—',
                r.blocked ? 'Maintenance' : r.readiness,
                time(r.inspection),
              ])}
          />
        </section>
      )}
      {tab === 'Breakfast' && (
        <section>
          <h2>Breakfast daily review · {d.day}</h2>
          <p>
            {meals.length} entries · {meals.filter((e) => e.status === 'served').length} served ·{' '}
            {meals.filter((e) => e.mode === 'delivery').length} deliveries ·{' '}
            {meals.filter((e) => e.pending === 'true').length} awaiting approval ·{' '}
            {meals.reduce((n, e) => n + e.extras, 0)} extra orders
          </p>
          <Table
            headers="Room|Service entries|Extra orders|Updated"
            rows={(d.breakfast ?? [])
              .filter((r) =>
                match(
                  r.number,
                  r.entries?.map((e) => e.status),
                ),
              )
              .map((r) => [
                r.number,
                r.entries
                  ?.map(
                    (e) =>
                      (e.mode ?? 'Unspecified') +
                      ' · ' +
                      e.status +
                      (e.pending === 'true' ? ' · review' : ''),
                  )
                  .join(', '),
                r.entries?.reduce((n, e) => n + e.extras, 0),
                time(r.updated),
              ])}
          />
        </section>
      )}
      {tab === 'Sales & cash' &&
        (sales ? (
          <section>
            <h2>Sales and settlements</h2>
            <p>
              Sales {money(sales.totals.sales)} · Net collected {money(sales.totals.net)} · Due{' '}
              {money(sales.totals.outstanding)} · Refunded {money(sales.totals.refunded)}
            </p>
            <p>
              Sales follow the original bill and its outlet portions. Collections follow the cashier
              and time of receipt. Verify settlement timing separately.
            </p>
            <h3>Sales by origin</h3>
            <Table
              headers="Origin|Type|Bills|Sales|Outstanding"
              rows={Array.from(new Set(sales.bills.map((b) => b.origin))).flatMap((origin) =>
                [false, true].flatMap((split) => {
                  const group = sales.bills.filter((b) => b.origin === origin && b.split === split);
                  return group.length
                    ? [
                        [
                          origin,
                          split ? 'Split' : 'Direct',
                          group.length,
                          money(group.reduce((n, b) => n + b.amount, 0)),
                          money(group.reduce((n, b) => n + b.due, 0)),
                        ],
                      ]
                    : [];
                }),
              )}
            />
            <h3>Guest bills · one row per order</h3>
            <Table
              headers="Bill|Origin|Portions and sales credit|Amount|Due"
              rows={sales.bills
                .filter((b) =>
                  match(
                    b.number,
                    b.origin,
                    b.split ? 'split' : 'direct',
                    b.orderedBy,
                    b.parts?.map((p) => p.outlet + ' ' + p.staff),
                  ),
                )
                .map((b) => [
                  b.number,
                  b.origin,
                  <details>
                    <summary>
                      {b.split ? 'Split · ' + (b.parts?.length ?? 0) + ' portions' : 'Direct'}
                    </summary>
                    {b.split && (
                      <p>
                        Ordered by {b.orderedBy || 'Unknown'} · {b.origin}
                      </p>
                    )}
                    {b.parts?.map((p) => (
                      <p key={p.code}>
                        {p.code} · {p.outlet} · {p.staff || 'Unassigned'} · {money(p.net)} · Due{' '}
                        {money(p.due)}
                      </p>
                    ))}
                    {b.lines?.join(', ')}
                  </details>,
                  money(b.amount),
                  money(b.due),
                ])}
            />
            <h3>Collection evidence</h3>
            <Table
              headers="Bill|Time|Channel|Collector|Amount"
              rows={sales.receipts
                .filter((r) => match(r.number, r.collector, r.method))
                .map((r) => [r.number, time(r.at), r.method, r.collector, money(r.amount)])}
            />
            <h3>Payment matching</h3>
            <p>
              Payment records only. Pending matches are excluded from the difference until a
              settlement is linked.
            </p>
            <Table
              headers="Method|Records|Pending|Matched settlement|Net payment less settlement"
              rows={(sales.matching ?? []).map((m) => [
                m.method,
                m.payments,
                m.unmatched,
                m.payments === m.unmatched ? 'Pending' : money(m.matched),
                m.payments === m.unmatched ? 'Pending' : money(m.expected - m.matched),
              ])}
            />
            <h3>Till reconciliation</h3>
            <Table
              headers="Register|Closed|Counted less expected"
              rows={sales.tills.map((t) => [
                t.registerName,
                t.closedAt ? time(t.closedAt) : 'Open',
                t.countedMinor == null || t.expectedMinor == null
                  ? 'Pending'
                  : money(t.countedMinor - t.expectedMinor),
              ])}
            />
          </section>
        ) : (
          <p>Sales unavailable · check active outlets</p>
        ))}
      {tab === 'People & service' && d.service && (
        <section>
          <h2>Shift cover</h2>
          <Table
            headers="Team member|Outlet|Role|Window|Attendance"
            rows={rota
              .filter((r) => match(r.user.name, r.role, r.outlet?.nameI18n.en))
              .map((r) => {
                const login = logged(r);
                return [
                  r.user.name,
                  r.outlet?.nameI18n.en || 'Property',
                  r.role,
                  time(r.startsAt) + ' – ' + time(r.endsAt),
                  (r.origin === 'staff_login'
                    ? 'Login'
                    : login
                      ? 'Roster · ' +
                        Math.max(
                          0,
                          Math.floor((Date.parse(login.startsAt) - Date.parse(r.startsAt)) / 60000),
                        ) +
                        ' min late'
                      : 'Roster · no login') +
                    (r.extensions.length ? ' · Extension requested' : ''),
                ];
              })}
          />
          <h3>Split preparation</h3>
          <p>
            90th percentile acceptance ·{' '}
            {p90 == null ? 'Insufficient data' : Math.ceil(p90) + ' min'} across {response.length}{' '}
            timed tickets · Review at 5 min, escalate at 10 min
          </p>
          <Table
            headers="Order|Route|Stage|Wait|Print"
            rows={tickets
              .filter((t) => match(t.number, t.origin, t.destination, t.stage))
              .map((t) => [
                t.number,
                t.origin + ' → ' + t.destination,
                t.stage,
                !t.waiting
                  ? 'Missing start'
                  : t.accepted
                    ? Math.round((Date.parse(t.accepted) - Date.parse(t.waiting)) / 60000) + ' min'
                    : minutes(t.waiting) + ' min',
                t.print,
              ])}
          />
          <h3>Guest requests · live</h3>
          <Table
            headers="Request|Team|Status|Opened"
            rows={d.service.requests.map((r) => [
              r.type,
              r.serviceTeam,
              r.escalatedAt ? 'Escalated' : r.status,
              time(r.createdAt),
            ])}
          />
        </section>
      )}
      {tab === 'Stock & devices' && (
        <section>
          <h2>Available stock · live</h2>
          <p>{low.length} at or below minimum · available equals on hand less reserved.</p>
          <Table
            headers="Location|Product|Available|Minimum|Updated"
            rows={(d.stock ?? [])
              .filter((s) => match(s.product, s.location))
              .map((s) => [
                s.location,
                s.product,
                <b className={s.available <= s.minimum ? 'urgent' : ''}>{s.available}</b>,
                s.minimum,
                time(s.updated),
              ])}
          />
          <h3>Receipts and transfers · posted</h3>
          <Table
            headers="When|Location|Product|Movement|Units"
            rows={(d.movement ?? [])
              .filter((m) => match(m.location, m.product))
              .map((m) => [
                time(m.at),
                m.location,
                m.product,
                m.kind === 'transfer_in'
                  ? 'Transfer in'
                  : m.kind === 'transfer'
                    ? 'Transfer out'
                    : 'Received',
                m.units,
              ])}
          />
          <h3>Count differences</h3>
          <Table
            headers="When|Location|Product|Count|Difference"
            rows={(d.variances ?? []).map((v) => [
              time(v.at),
              v.location,
              v.product,
              v.phase,
              v.difference,
            ])}
          />
          <h3>Windows terminals</h3>
          <Table
            headers="Device|Version|Last seen|Connection"
            rows={(d.terminals ?? []).map((t) => [
              t.name,
              t.version,
              time(t.seen),
              !t.seen || minutes(t.seen) >= 5 ? 'Check connection' : t.status,
            ])}
          />
        </section>
      )}
      {can('coordinate') && (
        <div className="ho-links">
          {link('/staff-shifts', 'Staff shifts')}
          {link('/shift-handover', 'Handovers')}
          {link('/approvals', 'Approvals')}
          {link('/support', 'Support')}
        </div>
      )}
      {editor && (
        <div className="ho-back">
          <form
            role="dialog"
            aria-modal="true"
            aria-label={editor.action}
            onSubmit={(e) => {
              e.preventDefault();
              void save(e.currentTarget, editor);
            }}
          >
            <h2>
              <ClipboardCheck size={21} />{' '}
              {editor.action === 'Open' ? 'New follow-up' : editor.action}
            </h2>
            {editor.job && <strong>{editor.job.subject}</strong>}
            {editor.action === 'Open' && (
              <>
                <input type="hidden" name="id" defaultValue={crypto.randomUUID()} />
                <label>
                  Subject
                  <input
                    required
                    name="subject"
                    minLength={3}
                    maxLength={200}
                    defaultValue={editor.signal?.subject}
                  />
                </label>
              </>
            )}
            {['Open', 'Limit'].includes(editor.action) && (
              <label>
                Category
                <select name="category" defaultValue={editor.signal?.category}>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                      {editor.action === 'Limit'
                        ? ' · ' + money(d.limits.find((l) => l.category === c)?.maximum ?? 0)
                        : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {['Open', 'Assign'].includes(editor.action) && (
              <>
                {['staff', 'backup'].map((key, i) => (
                  <label key={key}>
                    {i ? 'Relief if overdue' : 'Responsible person'}
                    <select
                      name={key}
                      required={!i}
                      defaultValue={(i ? editor.job?.backup : editor.job?.assignee) || ''}
                    >
                      <option value="">{i ? 'None' : 'Choose a person'}</option>
                      {d.people.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Due in minutes
                  <input
                    required
                    type="number"
                    min="1"
                    max="43200"
                    name="minutes"
                    defaultValue={editor.signal?.urgent ? 10 : 60}
                  />
                </label>
              </>
            )}
            {['Limit', 'Open'].includes(editor.action) && (
              <label>
                {editor.action === 'Limit'
                  ? 'Maximum per request · 0 disables delegation'
                  : 'Amount requiring independent approval (optional)'}{' '}
                · {d.hotel.baseCurrency}
                <input
                  type="number"
                  required={editor.action === 'Limit'}
                  min={editor.action === 'Limit' ? 0 : 0.01}
                  step=".01"
                  max="20000000"
                  name={editor.action === 'Limit' ? 'maximum' : 'amount'}
                />
              </label>
            )}
            <label>
              Reason or evidence
              <textarea
                name="note"
                minLength={4}
                maxLength={600}
                required
                rows={3}
                defaultValue={editor.signal?.detail}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="ho-actions">
              <button type="button" disabled={busy} onClick={() => edit(undefined)}>
                Cancel
              </button>
              <button disabled={busy} className="primary">
                {busy ? 'Saving…' : 'Confirm ' + editor.action.toLowerCase()}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
