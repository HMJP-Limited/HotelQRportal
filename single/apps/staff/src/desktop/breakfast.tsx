import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Coffee, RefreshCw, X } from 'lucide-react';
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
type Board = {
  day: string;
  today: string;
  zone: string;
  deliveryMinor: number;
  methods: string[];
  rights: { supervisor: boolean; reception: boolean; service: boolean; kitchen: boolean };
  outlet: string | null;
  rooms: Room[];
  bills: {
    id: string;
    number: string;
    due: number;
    total: number;
    status: string;
    method: string;
  }[];
};
type Command = {
  action:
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
  guests?: string[];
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
  const dialog = useRef<HTMLDialogElement>(null);
  const online = usePosConnection()?.state === 'online';
  const client = useQueryClient();
  const navigate = useNavigate();
  const [day, date] = useState(''),
    [term, search] = useState(''),
    [filter, show] = useState<Filter>('all'),
    [selected, select] = useState('');
  const [saving, busy] = useState(false),
    [error, warn] = useState('');
  const roles = user.roles.filter(
    (r) =>
      r.propertyId === propertyId &&
      [
        'manager',
        'group_admin',
        'property_admin',
        'front_desk',
        'waiter',
        'cashier',
        'kitchen',
        'runner',
      ].includes(r.role),
  );
  const scope = roles.some((r) => !r.outletId) ? null : roles[0]?.outletId;
  const url =
    '/api/v1/staff/breakfast/' +
    propertyId +
    '?propertyId=' +
    propertyId +
    (scope ? '&outletId=' + scope : '');
  const query = useQuery({
    queryKey: ['breakfast', user.id, url, day],
    enabled: online,
    queryFn: ({ signal }) => api<Board>(url + (day ? '&day=' + day : ''), { signal }),
    retry: false,
    refetchInterval: saving ? false : 15000,
    gcTime: 0,
  });
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const data =
    query.error instanceof ApiError && [401, 403].includes(query.error.status)
      ? undefined
      : query.data;
  const people = data?.rooms.flatMap((r) => r.people ?? []) ?? [];
  const results =
    data?.rooms.filter(
      (r) =>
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
          revision: room.revision,
          day: data.day,
        }),
      });
      if (response.orderId)
        void client.invalidateQueries({
          predicate: (q) => String(q.queryKey[0]).includes('payment'),
        });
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
  const bills = data?.bills ?? [];
  return (
    <dialog
      ref={dialog}
      className="bf"
      aria-label="Breakfast register"
      onCancel={(e) => {
        if (saving) e.preventDefault();
      }}
      onClose={close}
    >
      <header>
        <Coffee size={25} />
        <div>
          <h2>Breakfast register</h2>
          <small>{data?.zone} · One included per occupied room</small>
        </div>
        <input
          aria-label="Service date"
          type="date"
          max={data?.today}
          value={day || data?.day || ''}
          disabled={saving}
          onChange={(e) => {
            date(e.target.value);
            warn('');
            select('');
          }}
        />
        <button disabled={saving} onClick={() => date('')}>
          Today
        </button>
        <button
          aria-label="Refresh breakfast"
          disabled={saving || !online}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={17} />
        </button>
        <button aria-label="Close breakfast" disabled={saving} onClick={close}>
          <X size={20} />
        </button>
      </header>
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
          <nav aria-label="Filter rooms by breakfast status">
            {(Object.keys(filters) as Filter[]).map((f) => (
              <button
                key={f}
                disabled={saving}
                aria-pressed={f === filter}
                onClick={() => {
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
                    readOnly={readOnly}
                  />
                  {bills
                    .filter((b) => room.people?.some((p) => p.orderId === b.id))
                    .map((b) => (
                      <div key={b.id} className="bf-bill">
                        <b>
                          {b.number} · {methodName(b.method)}
                        </b>{' '}
                        {money(b.total)} · {b.due ? money(b.due) + ' due' : 'Paid'}
                        {b.due > 0 &&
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
                                close();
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
          <footer>
            <span>
              {data.rooms.filter((r) => r.people?.length).length} occupied · {people.length} guests
              · {people.filter((p) => p.status === 'served' && p.mode === 'restaurant').length}{' '}
              dine-in
            </span>
            <b>
              {bills.length} deliveries · {money(bills.reduce((s, b) => s + b.total, 0))} billed ·{' '}
              {money(bills.reduce((s, b) => s + b.due, 0))} due
            </b>
          </footer>
        </>
      )}
    </dialog>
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
  const [guest, name] = useState(''),
    [extra, setExtra] = useState(''),
    [reason, explain] = useState(''),
    [meal, choose] = useState(''),
    [mode, setMode] = useState<Mode>('restaurant'),
    [method, setMethod] = useState('');
  const [slots, pick] = useState<number[]>(people.length === 1 ? [0] : []);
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
  const editable = data.day === data.today;
  return (
    <>
      {room.changed && <p role="alert">Stay changed. Check with reception before service.</p>}
      <fieldset disabled={readOnly}>
        {people.length > 1 && <small>Select guests together for a single delivery.</small>}
        {people.map((p, i) => (
          <label className="bf-person" key={i}>
            <input
              type="checkbox"
              checked={slots.includes(i)}
              onChange={() =>
                pick(slots.includes(i) ? slots.filter((x) => x !== i) : [...slots, i])
              }
            />
            <span>
              <b>{p.guest}</b> ·{' '}
              {i === 0 ? 'Included' : p.pending ? 'Extra requested' : 'Approved extra'}{' '}
              {p.meal && (
                <small>
                  {p.meal} · {p.mode === 'delivery' ? 'Room delivery' : 'Restaurant'}
                </small>
              )}
            </span>
            <strong>{labels[p.status]}</strong>
          </label>
        ))}
        {!people.length && (!editable || !rights.reception) && (
          <p>
            {room.people ? 'Vacant' : 'Occupancy unconfirmed. Reception must verify the guest.'}
          </p>
        )}
        {editable && !!people.length && !room.changed && (
          <>
            {!same && <p>Select guests at the same stage with the same service method.</p>}
            {same && first && status !== 'served' && (
              <>
                {status === 'waiting' && rights.service && (
                  <>
                    <div className="bf-row">
                      <button
                        aria-pressed={mode === 'restaurant'}
                        onClick={() => setMode('restaurant')}
                      >
                        Restaurant · Free
                      </button>
                      <button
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
                    <button
                      className="bf-main"
                      disabled={!meal.trim()}
                      onClick={() => save({ action: 'request', mode, meal, slots })}
                    >
                      Request breakfast
                    </button>
                  </>
                )}
                {(status === 'waiting' || status === 'pending') && rights.service && (
                  <div className="bf-row">
                    <button onClick={() => save({ action: 'decline', slots })}>Declined</button>
                    <button onClick={() => save({ action: 'missed', slots })}>No-show</button>
                  </div>
                )}
                {status === 'requested' && rights.kitchen && (
                  <button className="bf-main" onClick={() => save({ action: 'ready', slots })}>
                    Mark ready
                  </button>
                )}
                {status === 'ready' && rights.service && (
                  <>
                    {delivery &&
                      (methods.length ? (
                        <>
                          <small>
                            Confirm only after delivery. One unpaid bill for {slots.length}{' '}
                            guest(s). Verify payment separately in Till.
                          </small>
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
                        save({ action: 'serve', slots, method: delivery ? method : undefined })
                      }
                    >
                      {delivery
                        ? 'Confirm delivery · bill ' + money(data.deliveryMinor)
                        : 'Confirm served · Free'}
                    </button>
                  </>
                )}
                {rights.supervisor && status !== 'waiting' && (
                  <details>
                    <summary>{status === 'pending' ? 'Approve extra' : 'Reopen selection'}</summary>
                    {reasonInput}
                    <button
                      disabled={!approval}
                      onClick={() =>
                        save({ action: status === 'pending' ? 'approve' : 'reset', slots, reason })
                      }
                    >
                      {status === 'pending' ? 'Approve complimentary extra' : 'Return to register'}
                    </button>
                  </details>
                )}
              </>
            )}
            {rights.reception && (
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
                  disabled={!extra.trim()}
                  onClick={() => save({ action: 'add', guests: [extra] })}
                >
                  Add for supervisor approval
                </button>
              </details>
            )}
          </>
        )}
        {editable &&
          rights.reception &&
          (!people.length || people.every((p) => p.status === 'waiting')) && (
            <details open={!people.length}>
              <summary>{people.length ? 'Correct occupancy' : 'Confirm occupancy'}</summary>
              {guestInput}
              {correcting && reasonInput}
              <div className="bf-row">
                <button
                  className="bf-main"
                  disabled={!guest.trim() || (correcting && !approval)}
                  onClick={() =>
                    save({
                      action: 'register',
                      guests: [guest],
                      reason: correcting ? reason : undefined,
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
