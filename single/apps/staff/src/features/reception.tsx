import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  deskPath,
  visibleQueues,
  deskOperation,
  deskFilters,
  detailLines,
  queueLine,
  dateLabel,
  type QueueQuery,
  type DeskQueue,
  deskSections,
  deskDate,
  type DeskSection,
  type ReceptionDesk,
} from '@hotelqr/contracts';
import { api, ApiError } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import './reception.css';

export function Reception({ user }: { user: string }) {
  const [hotel, choose] = useState('');
  return <Desk key={hotel + user} hotel={hotel} user={user} choose={choose} />;
}
function Desk({
  hotel,
  user,
  choose,
}: {
  hotel: string;
  user: string;
  choose: (p: string) => void;
}) {
  const [tab, open] = useState<DeskSection>('Today'),
    [selected, pick] = useState('');
  const [input, edit] = useState(''),
    [search, find] = useState('');
  const [now, tick] = useState(Date.now),
    [online, connect] = useState(navigator.onLine);
  const [generation, recheck] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    const check = () => {
      connect(navigator.onLine);
      recheck((n) => n + 1);
    };
    const signOut = () => {
      if (currentUser()?.id !== user || !isAuthenticated()) window.location.replace('/login');
    };
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    window.addEventListener('storage', signOut);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
      window.removeEventListener('offline', check);
      window.removeEventListener('storage', signOut);
      document.removeEventListener('visibilitychange', check);
    };
  }, [user]);
  const [work, filter] = useState<QueueQuery>({});
  const path = deskPath(hotel, tab, selected, work);
  const state = useQuery({
    queryKey: ['reception', user, path, search, generation],
    queryFn: ({ signal }) =>
      api<ReceptionDesk>('/api/v1' + path, {
        signal,
        cache: 'no-store',
        headers: search ? { 'x-reception-search': encodeURIComponent(search) } : {},
      }),
    retry: false,
    enabled: online,
    refetchInterval: 15000,
    gcTime: 0,
  });
  const data = state.data;
  const property = data?.properties.find((p) => p.id === data.property);
  useEffect(() => {
    if (!hotel && property && data?.operatorId === user) choose(property.id);
  }, [hotel, property, data?.operatorId, user, choose]);
  useWorkspaceScope({ propertyId: property?.id, propertyName: property?.name });
  const denied = state.error instanceof ApiError && [401, 403].includes(state.error.status);
  if (
    !online ||
    state.isError ||
    !data ||
    !property ||
    (hotel && hotel !== property.id) ||
    data.operatorId !== user ||
    currentUser()?.id !== user ||
    !isAuthenticated() ||
    now - state.dataUpdatedAt > 35000
  )
    return (
      <main className="staff-page rx">
        <p role="status">
          {!online
            ? 'Offline · Reception records hidden until reconnection.'
            : denied
              ? 'Reception access is unavailable. Check your assignment or sign in again.'
              : state.isPending
                ? 'Checking reception access…'
                : 'Cannot verify reception access. Records hidden.'}
        </p>
        {online && !state.isPending && (
          <button
            onClick={() => {
              open('Today');
              filter({});
              find('');
              pick('');
              recheck((n) => n + 1);
            }}
          >
            Check access again
          </button>
        )}
      </main>
    );
  const clock = Date.parse(data.now) + Math.max(0, now - state.dataUpdatedAt);
  const shift = data.shift && Date.parse(data.shift.endsAt) > clock ? data.shift : null;
  const booking = data.selected;
  const shiftLabel = shift
    ? shift.role.replaceAll('_', ' ') +
      ' · ' +
      deskDate(shift.startsAt) +
      ' – ' +
      deskDate(shift.endsAt)
    : 'No current hotel shift';
  const list = data.work;
  const operation = deskOperation(booking);
  const controls =
    '/management/hotel-controls?reception=' +
    data.property +
    (operation
      ? '&operation=' + operation.kind + '&booking=' + encodeURIComponent(operation.booking)
      : '');
  const active = search ? 'Search results' : tab;
  return (
    <main className="staff-page rx" data-layout={data.layout}>
      <header>
        <div>
          <small>{property?.name}</small>
          <h1>Reception</h1>
        </div>
        {data.properties.length > 1 && (
          <label>
            Hotel
            <select value={data.property} onChange={(e) => choose(e.target.value)}>
              {data.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div>
          <b>{data.operator}</b>
          <br />
          {shiftLabel}
        </div>
        <div>
          <b>{deskDate(clock, true)} WAT</b> · {data.today}
          <br />
          Online · Updated {deskDate(data.now, true)}
        </div>
        <button disabled={state.isFetching} onClick={() => void state.refetch()}>
          Refresh
        </button>
      </header>
      {!data.layout ? (
        <p role="status">
          Management must choose a reception layout in QR Admin under Booking &amp; Room Management
          before the workspace opens.
        </p>
      ) : (
        <>
          <nav aria-label="Reception">
            {deskSections
              .filter((t) => t !== 'Guests' || data.guestAccess)
              .map((t) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  onClick={() => {
                    open(t);
                    filter({});
                    edit('');
                    find('');
                  }}
                >
                  {t}
                </button>
              ))}
          </nav>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              filter({});
              find(input.trim());
            }}
          >
            <input
              aria-label="Search reservations"
              maxLength={160}
              placeholder={
                data.guestAccess
                  ? 'Booking, room or last 3 contact reference characters'
                  : 'Booking reference or room number'
              }
              value={input}
              onChange={(e) => edit(e.target.value)}
            />
            <button>Search</button>
            {(search || input) && (
              <button
                type="button"
                onClick={() => {
                  edit('');
                  find('');
                }}
              >
                Clear
              </button>
            )}
          </form>
          {tab === 'Today' && (
            <div className="rx-filters">
              <label>
                Work queue
                <select
                  value={work.queue || ''}
                  onChange={(e) => {
                    edit('');
                    find('');
                    filter(e.target.value ? { queue: e.target.value as DeskQueue } : {});
                  }}
                >
                  <option value="">Today’s diary</option>
                  {visibleQueues(data.manage).map((q) => (
                    <option key={q}>{q}</option>
                  ))}
                </select>
              </label>
              {list && (
                <>
                  {deskFilters.map((k) =>
                    k === 'date' ? (
                      <label key={k}>
                        {dateLabel(work.queue)}
                        <input
                          type="date"
                          value={work.date || ''}
                          onChange={(e) => filter({ ...work, date: e.target.value, page: 0 })}
                        />
                      </label>
                    ) : list.choices[k].length || work[k] ? (
                      <label key={k}>
                        {k === 'clerk' ? 'Assigned clerk' : k[0]!.toUpperCase() + k.slice(1)}
                        <select
                          value={work[k] || ''}
                          onChange={(e) => filter({ ...work, [k]: e.target.value, page: 0 })}
                        >
                          <option value="">All</option>
                          {work[k] && !list.choices[k].some((o) => o.value === work[k]) && (
                            <option value={work[k]}>Unavailable</option>
                          )}
                          {list.choices[k].map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null,
                  )}
                  <button onClick={() => filter({ queue: work.queue })}>Reset filters</button>
                </>
              )}
            </div>
          )}
          <div className="rx-content">
            <section>
              {list ? (
                <>
                  <h2>
                    {work.queue} · {list.total}
                  </h2>
                  <p>Overdue first · All times WAT</p>
                  {!list.total && <p>No matching work.</p>}
                  {list.rows.map((r) =>
                    r.booking ? (
                      <button
                        className="rx-task"
                        key={r.id}
                        data-late={r.overdue}
                        aria-pressed={r.booking === booking?.id}
                        onClick={() => pick(r.booking!)}
                      >
                        <strong>{r.title}</strong>
                        <span>{queueLine(r)}</span>
                      </button>
                    ) : (
                      <article className="rx-task" key={r.id} data-late={r.overdue}>
                        <strong>{r.title}</strong>
                        <span>{queueLine(r)}</span>
                      </article>
                    ),
                  )}
                  {list.total > 50 && (
                    <div>
                      <button
                        disabled={!list.page}
                        onClick={() => filter({ ...work, page: list.page - 1 })}
                      >
                        Previous
                      </button>{' '}
                      Page {list.page + 1}{' '}
                      <button
                        disabled={(list.page + 1) * 50 >= list.total}
                        onClick={() => filter({ ...work, page: list.page + 1 })}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <h2>
                    {active}
                    {tab !== 'Shift' || search
                      ? ' · ' + data.bookings.length + (data.more ? '+' : '')
                      : ''}
                  </h2>
                  {tab === 'Shift' && !search ? (
                    <p>
                      {data.operator} · {shiftLabel}
                    </p>
                  ) : (
                    <>
                      {data.more && (
                        <p>First 50 matches. Narrow your search to find another booking.</p>
                      )}
                      {!data.bookings.length && <p>No matching reservations.</p>}
                      {data.bookings.map((b) => (
                        <button
                          className="rx-row"
                          key={b.id}
                          aria-pressed={booking?.id === b.id}
                          onClick={() => pick(b.id)}
                        >
                          <strong>
                            {tab === 'Rooms'
                              ? 'Room ' + b.number
                              : tab === 'Calendar'
                                ? b.arrival
                                : tab === 'Guests'
                                  ? b.guest || 'No contact reference'
                                  : b.reference}
                          </strong>
                          <span>
                            {tab !== 'Today' ? b.reference + ' · ' : ''}Room {b.number}
                            {search && b.guest ? ' · ' + b.guest : ''}
                          </span>
                          <span>
                            {b.arrival} → {b.departure}
                          </span>
                          <b>{b.state}</b>
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
            </section>
            <aside aria-label="Booking drawer" aria-live="polite">
              <small>Selected reservation</small>
              {booking ? (
                <>
                  <h2>{booking.reference}</h2>
                  <p>
                    Room {booking.number} · {booking.state}
                  </p>
                  <p>
                    {booking.arrival} → {booking.departure}
                  </p>
                  {booking.guest && <p>Guest reference {booking.guest}</p>}
                  {booking.detail &&
                    detailLines(booking.detail).map((line, i) =>
                      i === 0 ? <h3 key={i}>Next · {line}</h3> : <p key={i}>{line}</p>,
                    )}
                  <button onClick={() => pick('')}>Clear selection</button>
                </>
              ) : (
                <p>Select a reservation to keep it in view across sections.</p>
              )}
              {data.manage && <a href={controls}>Open reservation controls →</a>}
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
