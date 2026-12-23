import { PeriodPicker, bounds, titles, type Selection } from './report-period.js';
import type { BreakfastPeriod, ExceptionsReport } from './breakfast-document.js';
import { pos } from './bridge.js';
import { browserDocument } from '../features/assisted-orders/order-document.js';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Printer, Coffee, RefreshCw, X } from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import { usePosConnection } from './connection.js';
import './breakfast.css';

const labels = {
  waiting: 'Waiting',
  pending: 'Needs approval',
  requested: 'Requested',
  ready: 'Ready',
  served: 'Served',
  declined: 'Declined',
  missed: 'No-show',
};
type Status = keyof typeof labels;
type Mode = 'restaurant' | 'delivery';
type Person = {
  pending?: boolean;
  guest: string;
  own?: boolean;
  assigned?: boolean;
  stage?: string;
  instructions?: string;
  decision?: string;
  correction?: { own: boolean; reason?: string };
  status: Status;
  mode?: Mode;
  meal?: string;
  orderId?: string;
  at: string;
};
type Room = {
  id: string;
  number: string;
  floor?: string | null;
  revision: number;
  people: Person[] | null;
  activeStay: boolean;
  changed: boolean;
  staff?: string;
  updatedAt?: string;
};
export type Board = {
  policy: {
    revision: number;
    start: string;
    end: string;
    inHours: boolean;
    extras: string;
    freeExtras: number;
    approveLimit: number;
    corrections: string;
    multiUnit: boolean;
    delivery: boolean;
    independentPayment: boolean;
    requirePreparation: boolean;
    requireClaim: boolean;
    alertMinutes: number;
  };
  closedAt: string | null;
  propertyName: string;
  paper: string;
  reportOutlet?: string;
  day: string;
  today: string;
  zone: string;
  deliveryMinor: number;
  methods: string[];
  rights: Record<
    | 'identity'
    | 'financial'
    | 'close'
    | 'afterHours'
    | 'audit'
    | 'view'
    | 'occupancy'
    | 'guests'
    | 'approve'
    | 'requests'
    | 'prepare'
    | 'delivery'
    | 'payment'
    | 'correct'
    | 'reports',
    boolean
  >;
  outlet: string | null;
  rooms: Room[];
  bills: {
    id: string;
    number: string;
    dailyNumber?: string;
    ownDelivery: boolean;
    due: number;
    total: number;
    quantity: number;
    status: string;
    method: string;
  }[];
};
type Command = {
  action:
    | 'claim'
    | 'fail'
    | 'accept'
    | 'prepare'
    | 'reject'
    | 'confirmReset'
    | 'denyReset'
    | 'register'
    | 'add'
    | 'approve'
    | 'request'
    | 'serve'
    | 'decline'
    | 'missed'
    | 'ready'
    | 'vacant'
    | 'reset';
  instructions?: string;
  guests?: string[];
  quantity?: number;
  reason?: string;
  slots?: number[];
  method?: string;
  mode?: Mode;
  meal?: string;
};
const money = (n: number) =>
  '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: n % 100 ? 2 : 0 });
const methodName = (m: string) => (m === 'manual_pos' ? 'POS terminal' : 'Bank transfer');
const filters = { all: 'Rooms', unknown: 'Unconfirmed', vacant: 'Vacant', ...labels };
type Filter = keyof typeof filters;
function matches(room: Room, filter: Filter) {
  if (filter === 'all') return true;
  if (filter === 'unknown') return room.people === null;
  if (filter === 'vacant') return room.people?.length === 0;
  return room.people?.some((p) => p.status === filter);
}
function summary(room: Room) {
  if (!room.people) return room.activeStay ? 'Check guest' : 'Unconfirmed';
  if (!room.people.length) return 'Vacant';
  return [...new Set(room.people.map((p) => labels[p.status]))].join(' · ');
}
export function Breakfast({
  propertyId,
  user,
  close,
}: {
  propertyId: string;
  user: StaffIdentity;
  close: () => void;
}) {
  const connection = usePosConnection();
  const online = connection ? connection.state === 'online' : navigator.onLine;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [day, date] = useState(''),
    [term, search] = useState(''),
    [filter, show] = useState<Filter>('all'),
    [selected, select] = useState('');
  const [closing, toggleClose] = useState(false),
    [note, setNote] = useState(''),
    [lane, chooseLane] = useState('');
  const [saving, busy] = useState(false),
    [error, warn] = useState('');
  const roles = user.roles.filter((r) => r.propertyId === propertyId);
  const url = '/api/v1/staff/breakfast/' + propertyId + '?propertyId=' + propertyId;
  const query = useQuery({
    queryKey: ['breakfast', user.id, url, day],
    enabled: online,
    queryFn: ({ signal }) => api<Board>(url + (day ? '&day=' + day : ''), { signal }),
    retry: false,
    refetchInterval: saving ? false : 15000,
    gcTime: 0,
  });

  const data =
    query.error instanceof ApiError && [401, 403].includes(query.error.status)
      ? undefined
      : query.data;
  const people = data?.rooms.flatMap((r) => r.people ?? []) ?? [];
  const queue =
    lane ||
    (data?.rights.occupancy
      ? 'all'
      : data?.rights.payment
        ? 'unpaid'
        : data?.rights.requests
          ? 'all'
          : data?.rights.prepare
            ? 'kitchen'
            : data?.rights.approve
              ? 'approval'
              : data?.rights.delivery
                ? 'runner'
                : 'all');
  const pending = people.filter((p) => p.status === 'pending' || p.correction);
  const overdue = pending.filter(
    (p) => Date.now() - Date.parse(p.at) >= (data?.policy.alertMinutes ?? 10) * 60000,
  );
  function assignedRoom(r: Room) {
    if (queue === 'all') return true;
    if (queue === 'changed') return r.changed;
    return r.people?.some((p) =>
      queue === 'kitchen'
        ? p.status === 'requested'
        : queue === 'runner'
          ? p.mode === 'delivery' && p.status === 'ready'
          : queue === 'approval'
            ? p.status === 'pending' || p.correction
            : queue === 'unpaid'
              ? data?.bills.some((b) => b.id === p.orderId && b.due > 0)
              : p.status === 'waiting' || p.status === 'ready',
    );
  }
  const results =
    data?.rooms.filter(
      (r) =>
        assignedRoom(r) &&
        matches(r, filter) &&
        [r.number, r.floor, ...(r.people ?? []).map((p) => p.guest)]
          .join(' ')
          .toLowerCase()
          .includes(
            term
              .trim()
              .toLowerCase()
              .replace(/^room\s+/, ''),
          ),
    ) ?? [];
  const room = selected ? results.find((r) => r.id === selected) : results[0];
  const historical = data?.day !== data?.today;
  const readOnly = historical || !online || query.isError || saving;
  async function closeDay() {
    if (!data || readOnly || note.trim().length < 3) return;
    busy(true);
    warn('');
    try {
      await api('/api/v1/staff/breakfast/' + propertyId + '/close', {
        method: 'POST',
        body: JSON.stringify({ day: data.day, closed: !data.closedAt, reason: note }),
      });
      toggleClose(false);
      setNote('');
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Refresh the breakfast register.');
    } finally {
      await query.refetch();
      busy(false);
    }
  }
  const save = async (command: Command) => {
    if (!room || !data || readOnly) return;
    busy(true);
    warn('');
    try {
      const response = await api<{ orderId: string | null }>(url, {
        method: 'POST',
        body: JSON.stringify({
          ...command,
          requestId: crypto.randomUUID(),
          roomId: room.id,
          policyRevision: data.policy.revision,
          revision: room.revision,
          day: data.day,
        }),
      });
      if (response.orderId)
        void client.invalidateQueries({
          predicate: (q) => String(q.queryKey[0]).includes('payment'),
        });
      chooseLane('all');
      select(room.id);
      show('all');
      search('');
    } catch (e) {
      warn(
        'Room ' +
          room.number +
          ' · ' +
          (e instanceof ApiError ? e.message : 'Check the refreshed register before trying again.'),
      );
    } finally {
      await query.refetch();
      busy(false);
    }
  };
  const bills = (data?.bills ?? []).filter(
    (b) => !['voided', 'expired', 'cancelled'].includes(b.status),
  );
  const [reports, showReports] = useState(false);
  const [period, changePeriod] = useState<Selection>({ kind: 'week' });
  const dates = bounds(period, data?.today ?? '');
  const printReport = async (multi = false, audit = false) => {
    if (!data?.rights.reports || saving || !online) return;
    busy(true);
    warn('');
    try {
      if (multi && dates.error) throw Error(dates.error);
      const fresh = audit
        ? await api<ExceptionsReport>(
            '/api/v1/staff/breakfast/' +
              propertyId +
              '/exceptions?' +
              new URLSearchParams({ from: dates.start, through: dates.end }),
          )
        : multi
          ? {
              ...(await api<BreakfastPeriod>(
                '/api/v1/staff/breakfast/' +
                  propertyId +
                  '/report?' +
                  new URLSearchParams({ from: dates.start, through: dates.end }),
              )),
              title: titles[period.kind],
            }
          : await api<Board>(url + '&day=' + data.day);
      const reference =
        'day' in fresh
          ? fresh.day
          : (audit ? 'exceptions' : period.kind) + '-' + fresh.from + '-' + fresh.through;
      const { breakfastPdf } = await import('./breakfast-document.js');
      const bytes = await breakfastPdf(fresh, user.name);
      if (!pos) {
        warn(
          browserDocument(
            new Blob([bytes], { type: 'application/pdf' }),
            'Breakfast-' + reference + '.pdf',
            true,
          ),
        );
        return;
      }
      if (!fresh.reportOutlet)
        throw Error('Configure a rooms outlet before printing breakfast reports.');
      warn(
        (await pos.print(
          bytes,
          'Breakfast-' + reference + '-' + fresh.paper,
          fresh.reportOutlet,
          user.id,
          undefined,
          fresh.zone,
        )) ?? 'Check the printer.',
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not print breakfast summary.');
    } finally {
      busy(false);
    }
  };
  return (
    <main className="bf" aria-label="Breakfast register">
      <header>
        <Coffee size={25} />
        <div>
          <h2>Breakfast register</h2>
          <small>{data?.zone} · One included per occupied room</small>
        </div>
        {(data?.rights.financial || data?.rights.payment) && (
          <button
            disabled={saving}
            onClick={() => {
              void navigate({ to: '/breakfast-receipts', search: { propertyId } });
            }}
          >
            <Printer size={16} /> Receipts
          </button>
        )}
        {data?.rights.reports && (
          <>
            <button
              aria-label="Print breakfast summary"
              title="Print breakfast summary for all rooms"
              disabled={saving || !online}
              onClick={() => void printReport()}
            >
              <Printer size={16} /> Summary
            </button>
            <button
              type="button"
              aria-expanded={reports}
              disabled={saving}
              onClick={() => {
                changePeriod({ kind: 'week', anchor: data.day });
                showReports(!reports);
                warn('');
              }}
            >
              Period reports
            </button>
          </>
        )}
        <input
          aria-label="Service date"
          type="date"
          max={data?.today}
          value={day || data?.day || ''}
          disabled={saving || !data?.rights.reports}
          onChange={(e) => {
            date(e.target.value);
            showReports(false);
            warn('');
            select('');
          }}
        />
        <button
          disabled={saving}
          onClick={() => {
            date('');
            showReports(false);
          }}
        >
          Today
        </button>
        <button
          aria-label="Refresh breakfast"
          disabled={saving || !online}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={17} />
        </button>
        <button aria-label="Back from breakfast register" disabled={saving} onClick={close}>
          <X size={20} />
        </button>
      </header>
      {data?.rights.reports && reports && (
        <fieldset className="bf-report-period" disabled={saving || !online}>
          <PeriodPicker
            label="Breakfast"
            today={data.today}
            options={['day', 'week', 'month', 'year', 'range']}
            value={period}
            change={(v) => {
              changePeriod(v);
              warn('');
            }}
          />
          <button type="button" disabled={!!dates.error} onClick={() => void printReport(true)}>
            <Printer size={16} />
            Print report
          </button>
          {data.rights.audit && (
            <button
              type="button"
              disabled={!!dates.error}
              onClick={() => void printReport(true, true)}
            >
              Print exceptions
            </button>
          )}
        </fieldset>
      )}
      {(!online || query.isError || error) && (
        <div role="alert">
          {!online
            ? 'Offline · Reconnect before recording breakfast.'
            : query.isError
              ? 'Cannot refresh breakfast. Check your access and retry.'
              : error}
        </div>
      )}
      {!data ? (
        <p>{query.isFetching ? 'Loading rooms…' : 'Breakfast records unavailable.'}</p>
      ) : (
        <>
          <div className="bf-service">
            <select
              aria-label="Breakfast queue"
              value={queue}
              onChange={(e) => {
                chooseLane(e.target.value);
                show('all');
                select('');
                search('');
              }}
            >
              <option value="all">All rooms</option>
              <option value="service">Restaurant service</option>
              <option value="kitchen">Kitchen queue</option>
              <option value="runner">Room deliveries</option>
              <option value="approval">Awaiting review ({pending.length})</option>
              {(data.rights.payment || data.rights.financial) && (
                <option value="unpaid">Unpaid deliveries</option>
              )}
              <option value="changed">Stay changes</option>
            </select>
            <span>
              <strong>
                {data.closedAt
                  ? 'Service closed'
                  : historical
                    ? 'History'
                    : data.policy.inHours
                      ? 'Open for breakfast'
                      : 'Outside service hours'}
              </strong>{' '}
              · {data.policy.start} – {data.policy.end}
              <small>
                {data.policy.extras === 'blocked'
                  ? 'No extras'
                  : data.policy.extras === 'automatic'
                    ? 'Automatic extras per room · ' + data.policy.freeExtras
                    : 'Extras need independent approval'}
              </small>
            </span>
            {!!overdue.length && !historical && (
              <button
                className="bf-urgent"
                onClick={() => {
                  chooseLane('approval');
                  show('all');
                  select('');
                  search('');
                }}
              >
                {overdue.length} overdue
              </button>
            )}
            {data.rights.close && !historical && (
              <button disabled={readOnly} onClick={() => toggleClose(!closing)}>
                {data.closedAt ? 'Reopen service' : 'Close service'}
              </button>
            )}
          </div>
          {closing && data.rights.close && !historical && (
            <div className="bf-service">
              <span>
                {data.rooms.filter((r) => !r.people).length} unconfirmed ·{' '}
                {people.filter((p) => p.status === 'waiting').length} waiting · {pending.length}{' '}
                awaiting review
              </span>
              <input
                aria-label="Service review reason"
                placeholder="Reason or handover notes"
                maxLength={160}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="bf-main"
                disabled={readOnly || note.trim().length < 3}
                onClick={() => void closeDay()}
              >
                {data.closedAt ? 'Confirm reopening' : 'Confirm close'}
              </button>
              <button onClick={() => toggleClose(false)}>Cancel</button>
            </div>
          )}
          <nav aria-label="Filter rooms by breakfast status">
            {(Object.keys(filters) as Filter[]).map((f) => (
              <button
                key={f}
                disabled={saving}
                aria-pressed={f === filter}
                onClick={() => {
                  chooseLane('all');
                  show(f);
                  select('');
                  search('');
                }}
              >
                <b>
                  {f === 'all' || f === 'unknown' || f === 'vacant'
                    ? data.rooms.filter((r) => matches(r, f)).length
                    : people.filter((p) => p.status === f).length}
                </b>
                {filters[f]}
              </button>
            ))}
          </nav>
          <div className="bf-work">
            <section>
              <input
                aria-label="Find room"
                type="search"
                placeholder="Room, floor or guest reference"
                disabled={saving}
                value={term}
                onChange={(e) => {
                  chooseLane('all');
                  show('all');
                  search(e.target.value);
                  select('');
                }}
              />
              <div className="bf-rooms">
                {results.map((r) => (
                  <button
                    key={r.id}
                    disabled={saving}
                    aria-pressed={room?.id === r.id}
                    onClick={() => {
                      select(r.id);
                      warn('');
                    }}
                  >
                    <b>Room {r.number}</b>
                    <span>{summary(r)}</span>
                  </button>
                ))}
                {!results.length && <p>No matching rooms</p>}
              </div>
            </section>
            <section>
              {room ? (
                <>
                  <div className="bf-row">
                    <h3>Room {room.number}</h3>
                    <small>
                      {historical
                        ? 'History · read only'
                        : room.activeStay
                          ? 'Active stay'
                          : room.people?.length
                            ? 'Confirmed occupied'
                            : summary(room)}
                    </small>
                  </div>
                  {room.staff && room.updatedAt && (
                    <small>
                      Last change · {room.staff} ·{' '}
                      {new Date(room.updatedAt).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: data.zone,
                      })}
                    </small>
                  )}
                  <RoomEditor
                    key={data.day + room.id + ':' + room.revision}
                    room={room}
                    data={data}
                    save={save}
                    readOnly={readOnly || !!data.closedAt}
                  />
                  {bills
                    .filter((b) => room.people?.some((p) => p.orderId === b.id))
                    .map((b) => (
                      <div key={b.id} className="bf-bill">
                        <b>
                          {b.number} · {methodName(b.method)}
                        </b>{' '}
                        {b.quantity > 1
                          ? b.quantity + ' × ' + money(data.deliveryMinor) + ' = '
                          : ''}
                        {money(b.total)} · {b.due ? money(b.due) + ' due' : 'Paid'}
                        {b.due > 0 && b.ownDelivery && data.policy.independentPayment && (
                          <small>Another employee must verify this payment.</small>
                        )}
                        {b.due > 0 &&
                          !(b.ownDelivery && data.policy.independentPayment) &&
                          data.rights.payment &&
                          data.outlet &&
                          !roles.some(
                            (r) =>
                              r.role === 'cashier' && (!r.outletId || r.outletId === data.outlet),
                          ) && (
                            <BreakfastSettlement
                              key={b.id + ':' + b.due + b.method}
                              bill={b}
                              outlet={data.outlet}
                              disabled={readOnly}
                              refresh={() => query.refetch()}
                              busy={busy}
                            />
                          )}
                        {b.due > 0 &&
                          !(b.ownDelivery && data.policy.independentPayment) &&
                          data.rights.payment &&
                          data.outlet &&
                          roles.some(
                            (r) =>
                              r.role === 'cashier' && (!r.outletId || r.outletId === data.outlet),
                          ) && (
                            <button
                              disabled={!online || saving}
                              onClick={() => {
                                if (!data.outlet) return;
                                void navigate({
                                  to: '/assisted-orders/cashier',
                                  search: {
                                    outletId: data.outlet,
                                    bill: b.number,
                                    collection: 'manual',
                                  },
                                });
                              }}
                            >
                              Open in till
                            </button>
                          )}
                      </div>
                    ))}
                </>
              ) : (
                <p>Select a room to review breakfast.</p>
              )}
            </section>
          </div>
          {data.rights.reports && (
            <footer>
              <span>
                {data.rooms.filter((r) => r.people?.length).length} occupied · {people.length}{' '}
                guests ·{' '}
                {people.filter((p) => p.status === 'served' && p.mode === 'restaurant').length}{' '}
                dine-in
              </span>
              {data.rights.financial && (
                <b>
                  {bills.length} deliveries · {bills.reduce((s, b) => s + b.quantity, 0)} units ·{' '}
                  {money(bills.reduce((s, b) => s + b.total, 0))} billed ·{' '}
                  {money(bills.reduce((s, b) => s + b.due, 0))} due
                </b>
              )}
            </footer>
          )}
        </>
      )}
    </main>
  );
}

function RoomEditor({
  room,
  data,
  save,
  readOnly,
}: {
  room: Room;
  data: Board;
  save: (v: Command) => void;
  readOnly: boolean;
}) {
  const { rights, methods } = data;
  const people = room.people ?? [];
  const [guest, name] = useState(room.people?.length ? '' : room.number),
    [extra, setExtra] = useState(''),
    [reason, explain] = useState(''),
    [instructions, instruct] = useState(''),
    [meal, choose] = useState(''),
    [mode, setMode] = useState<Mode>('restaurant'),
    [method, setMethod] = useState('');
  const [slots, pick] = useState<number[]>(people.length === 1 ? [0] : []);
  const [quantity, setQuantity] = useState(1);
  const first = people[slots[0] ?? -1];
  const status = first?.status;
  const same = slots.every((i) => people[i]?.status === status && people[i]?.mode === first?.mode);
  const correcting = !!room.people;
  const delivery = first?.mode === 'delivery';
  const reasonInput = (
    <input
      placeholder="Reason (required)"
      aria-label="Reason"
      value={reason}
      onChange={(e) => explain(e.target.value)}
      maxLength={160}
    />
  );
  const guestInput = (
    <input
      placeholder="Guest initials or booking reference"
      aria-label="Guest reference"
      maxLength={48}
      value={guest}
      onChange={(e) => name(e.target.value)}
    />
  );
  const approval = reason.trim().length >= 3;
  const editable = data.day === data.today && !data.closedAt;
  const policy = data.policy;
  const outside = !policy.inHours && rights.afterHours;
  const takingOrders = policy.inHours || outside;
  const [overrideReason, justify] = useState('');
  const missingReason = outside && overrideReason.trim().length < 3;
  const exception = outside ? overrideReason.trim() : undefined;

  const automatic =
    policy.extras === 'automatic' &&
    people.filter((p) => p.decision === 'automatic').length < policy.freeExtras;
  const own = slots.some((i) => people[i]?.own);
  const correct = slots.some((i) => people[i]?.correction);
  const assigned = slots.every((i) => people[i]?.assigned);
  const claimed = slots.some((i) => people[i]?.stage === 'claimed');
  const canDeliver =
    assigned ||
    (!policy.requireClaim && !claimed && !slots.some((i) => people[i]?.stage === 'failed'));
  return (
    <>
      {room.changed && <p role="alert">Stay changed. Check with reception before service.</p>}
      <fieldset disabled={readOnly}>
        {outside && editable && (rights.occupancy || rights.requests || rights.guests) && (
          <label>
            Outside breakfast hours · Reason required to register or request a meal
            <input
              aria-label="After-hours reason"
              value={overrideReason}
              onChange={(e) => justify(e.target.value)}
              maxLength={160}
              placeholder="Why is service needed now?"
            />
          </label>
        )}
        {people.length > 1 && <small>Select guests together for a single delivery.</small>}
        {people.map((p, i) => (
          <label className="bf-person" key={i}>
            <input
              type="checkbox"
              checked={slots.includes(i)}
              onChange={() => {
                setQuantity(1);
                setMethod('');
                pick(slots.includes(i) ? slots.filter((x) => x !== i) : [...slots, i]);
              }}
            />
            <span>
              <b>{p.guest}</b> ·{' '}
              {i === 0
                ? 'Included'
                : p.decision === 'rejected'
                  ? 'Extra rejected'
                  : p.decision === 'automatic'
                    ? 'Automatic extra'
                    : p.pending
                      ? 'Extra requested'
                      : 'Approved extra'}{' '}
              {p.correction && <small>Correction pending · {p.correction.reason}</small>}
              {p.instructions && <small>Kitchen · {p.instructions}</small>}
              {p.meal && (
                <small>
                  {p.meal} · {p.mode === 'delivery' ? 'Room delivery' : 'Restaurant'}
                </small>
              )}
            </span>
            <strong>
              {p.decision === 'rejected'
                ? 'Rejected'
                : p.assigned
                  ? 'My trip'
                  : (p.stage ?? labels[p.status])}
            </strong>
          </label>
        ))}
        {!people.length && (!editable || !rights.occupancy) && (
          <p>
            {room.people ? 'Vacant' : 'Occupancy unconfirmed. Reception must verify the guest.'}
          </p>
        )}
        {editable && !!people.length && !room.changed && (
          <>
            {!same && <p>Select guests at the same stage with the same service method.</p>}
            {correct && (
              <div>
                <p>Correction awaiting another reviewer.</p>
                {rights.correct &&
                  slots.every((i) => people[i]?.correction && !people[i]?.correction?.own) && (
                    <>
                      {reasonInput}
                      <div className="bf-row">
                        <button
                          disabled={!approval}
                          onClick={() => save({ action: 'confirmReset', slots, reason })}
                        >
                          Approve correction
                        </button>
                        <button
                          disabled={!approval}
                          onClick={() => save({ action: 'denyReset', slots, reason })}
                        >
                          Reject correction
                        </button>
                      </div>
                    </>
                  )}
              </div>
            )}
            {same && !correct && first && status !== 'served' && (
              <>
                {status === 'waiting' && takingOrders && rights.requests && (
                  <>
                    <div className="bf-row">
                      <button
                        aria-pressed={mode === 'restaurant'}
                        onClick={() => setMode('restaurant')}
                      >
                        Restaurant · Free
                      </button>
                      <button
                        disabled={!policy.delivery}
                        aria-pressed={mode === 'delivery'}
                        onClick={() => setMode('delivery')}
                      >
                        Delivery · {money(data.deliveryMinor)}
                      </button>
                    </div>
                    <input
                      placeholder="Breakfast selection and preparation notes"
                      aria-label="Breakfast selection"
                      maxLength={120}
                      value={meal}
                      onChange={(e) => choose(e.target.value)}
                    />
                    <input
                      aria-label="Preparation instructions"
                      placeholder="Modifiers or allergy instructions (optional)"
                      maxLength={160}
                      value={instructions}
                      onChange={(e) => instruct(e.target.value)}
                    />
                    <button
                      className="bf-main"
                      disabled={!meal.trim() || missingReason}
                      onClick={() =>
                        save({
                          action: 'request',
                          reason: exception,
                          mode,
                          meal,
                          slots,
                          instructions: instructions.trim() || undefined,
                        })
                      }
                    >
                      Request breakfast
                    </button>
                  </>
                )}
                {(status === 'waiting' || status === 'pending') && rights.requests && (
                  <div className="bf-row">
                    <button onClick={() => save({ action: 'decline', slots })}>Declined</button>
                    <button onClick={() => save({ action: 'missed', slots })}>No-show</button>
                  </div>
                )}
                {status === 'requested' &&
                  rights.prepare &&
                  slots.every((i) => !people[i]?.stage) && (
                    <button onClick={() => save({ action: 'accept', slots })}>
                      Accept in kitchen
                    </button>
                  )}
                {status === 'requested' &&
                  rights.prepare &&
                  slots.every((i) => people[i]?.stage === 'accepted') && (
                    <button onClick={() => save({ action: 'prepare', slots })}>
                      Start preparing
                    </button>
                  )}
                {status === 'requested' &&
                  rights.prepare &&
                  (!policy.requirePreparation ||
                    slots.every((i) => people[i]?.stage === 'preparing')) && (
                    <button className="bf-main" onClick={() => save({ action: 'ready', slots })}>
                      Mark ready
                    </button>
                  )}
                {status === 'ready' &&
                  delivery &&
                  rights.delivery &&
                  (!claimed ? (
                    <button onClick={() => save({ action: 'claim', slots })}>Claim delivery</button>
                  ) : assigned ? (
                    <details>
                      <summary>Delivery failed</summary>
                      {reasonInput}
                      <button
                        disabled={!approval}
                        onClick={() => save({ action: 'fail', slots, reason })}
                      >
                        Release trip without charge
                      </button>
                    </details>
                  ) : (
                    <p>Check the assigned runner for each meal.</p>
                  ))}
                {status === 'ready' &&
                  (delivery ? rights.delivery && canDeliver : rights.requests) && (
                    <>
                      {delivery &&
                        (methods.length ? (
                          <>
                            <small>
                              Confirm only after delivery. One unpaid bill for {slots.length}{' '}
                              guest(s). Verify payment separately.
                            </small>
                            <div className="bf-row bf-quantity">
                              <strong>Delivery charge</strong>
                              <button
                                aria-label="Decrease delivery quantity"
                                disabled={quantity <= 1}
                                onClick={() => setQuantity(quantity - 1)}
                              >
                                −
                              </button>
                              <output aria-label="Delivery quantity">{quantity}</output>
                              <button
                                aria-label="Increase delivery quantity"
                                disabled={!policy.multiUnit || quantity >= slots.length}
                                onClick={() => setQuantity(quantity + 1)}
                              >
                                +
                              </button>
                              <b>× {money(data.deliveryMinor)}</b>
                            </div>
                            <select
                              aria-label="Payment method"
                              value={method}
                              onChange={(e) => setMethod(e.target.value)}
                            >
                              <option value="">Choose payment method</option>
                              {methods.map((m) => (
                                <option value={m} key={m}>
                                  {methodName(m)}
                                </option>
                              ))}
                            </select>
                          </>
                        ) : (
                          <p>
                            Ask staff with Rooms access to confirm delivery. An enabled POS or
                            transfer method is required.
                          </p>
                        ))}
                      <button
                        className="bf-main"
                        disabled={delivery && !methods.includes(method)}
                        onClick={() =>
                          save({
                            action: 'serve',
                            slots,
                            quantity: delivery ? quantity : undefined,
                            method: delivery ? method : undefined,
                          })
                        }
                      >
                        {delivery
                          ? 'Confirm delivery · bill ' + money(data.deliveryMinor * quantity)
                          : 'Confirm served · Free'}
                      </button>
                    </>
                  )}
                {status === 'pending' && own && (
                  <p>Waiting for another authorised employee to review.</p>
                )}
                {(status === 'pending' ? rights.approve && !own : rights.correct) &&
                  status !== 'waiting' && (
                    <details>
                      <summary>
                        {status === 'pending'
                          ? 'Approve extra'
                          : policy.corrections === 'approval'
                            ? 'Request correction'
                            : 'Reopen selection'}
                      </summary>
                      {reasonInput}
                      <button
                        disabled={!approval}
                        onClick={() =>
                          save({
                            action: status === 'pending' ? 'approve' : 'reset',
                            slots,
                            reason,
                          })
                        }
                      >
                        {status === 'pending'
                          ? 'Approve complimentary extra'
                          : policy.corrections === 'approval'
                            ? 'Submit for review'
                            : 'Return to register'}
                      </button>
                      {status === 'pending' && (
                        <button
                          disabled={!approval}
                          onClick={() => save({ action: 'reject', slots, reason })}
                        >
                          Reject extra
                        </button>
                      )}
                    </details>
                  )}
              </>
            )}
            {rights.guests && takingOrders && people.length < 12 && (
              <details>
                <summary>Add guest</summary>
                <input
                  placeholder="Guest initials or booking reference"
                  aria-label="Additional guest reference"
                  maxLength={48}
                  value={extra}
                  onChange={(e) => setExtra(e.target.value)}
                />
                <button
                  disabled={!extra.trim() || missingReason}
                  onClick={() => save({ action: 'add', guests: [extra], reason: exception })}
                >
                  {automatic ? 'Add complimentary guest' : 'Add for supervisor approval'}
                </button>
              </details>
            )}
          </>
        )}
        {editable &&
          rights.occupancy &&
          takingOrders &&
          (!people.length || people.every((p) => p.status === 'waiting')) && (
            <details open={!people.length}>
              <summary>{people.length ? 'Correct occupancy' : 'Confirm occupancy'}</summary>
              {guestInput}
              {correcting && reasonInput}
              <div className="bf-row">
                <button
                  className="bf-main"
                  disabled={!guest.trim() || missingReason || (correcting && !approval)}
                  onClick={() =>
                    save({
                      action: 'register',
                      guests: [guest],
                      reason: correcting ? reason : exception,
                    })
                  }
                >
                  Confirm occupied
                </button>
                {!room.activeStay && (
                  <button
                    disabled={correcting && !approval}
                    onClick={() =>
                      save({ action: 'vacant', reason: correcting ? reason : undefined })
                    }
                  >
                    Mark vacant
                  </button>
                )}
              </div>
              {people.length > 1 && <small>Replacing occupants clears unserved approvals.</small>}
            </details>
          )}
      </fieldset>
    </>
  );
}

function BreakfastSettlement({
  bill,
  outlet,
  refresh,
  disabled,
  busy,
}: {
  bill: Board['bills'][number];
  outlet: string;
  refresh: () => Promise<unknown>;
  disabled: boolean;
  busy: (v: boolean) => void;
}) {
  const [message, notice] = useState('');
  return (
    <details className="bf-payment">
      <summary>Record delivery payment</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (disabled) return;
          const fields = new FormData(e.currentTarget);
          const amount = Number(fields.get('amount'));
          if (!Number.isFinite(amount) || amount !== bill.due / 100)
            return notice('The amount must match this bill.');
          busy(true);
          notice('');
          try {
            await api(
              '/api/v1/staff/outlets/' +
                outlet +
                '/manual-payments/' +
                bill.id +
                '/breakfast-confirm',
              {
                method: 'POST',
                body: JSON.stringify({
                  expectedMethod: bill.method,
                  amountMinor: bill.due,
                  reference: fields.get('reference'),
                }),
              },
            );
            notice('Payment recorded. Refresh the register to check the bill.');
          } catch (e) {
            notice(e instanceof ApiError ? e.message : 'Check the bill before retrying.');
          } finally {
            await refresh();
            busy(false);
          }
        }}
      >
        <fieldset disabled={disabled}>
          <small>
            Verify the bank credit or terminal approval for {bill.number} before recording payment.
          </small>
          <label>
            Amount received (NGN)
            <input name="amount" required type="number" min="0.01" step="0.01" />
          </label>
          <label>
            {bill.method === 'manual_pos' ? 'Terminal RRN' : 'Credited bank reference'}
            (optional) <input name="reference" minLength={4} maxLength={80} />
          </label>
          <button className="bf-main">Confirm verified payment</button>
        </fieldset>
        {message && <p role="status">{message}</p>}
      </form>
    </details>
  );
}
