import { pos } from '../desktop/bridge.js';
import { useCheckout, type CheckoutProps } from '../lib/use-checkout.js';
import { useFolio, type FolioProps } from '../lib/use-folio.js';
import { useResidence, type ResidenceProps } from '../lib/use-residence.js';
import { useStayDocuments, type IssueProps } from '../lib/use-stay-documents.js';
import { useAdmission, type AdmissionProps } from '../lib/use-admission.js';
import { useGuestRegister, type RegisterProps } from '../lib/use-guest-register.js';
import { deskOutbox } from '../lib/desk-outbox.js';
import { useDeskContinuity } from '../lib/use-desk-continuity.js';
import { Board, QuoteDesk } from './reception-board.js';
import { useRef, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  deskPath,
  holdClock,
  quoteTarget,
  type QuoteTarget,
  type DeskQuote,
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
  const [first, move] = useState('');
  const [quote, launch] = useState<{ walk: boolean; target?: QuoteTarget }>();
  const restore = useRef('');
  const path = deskPath(hotel, tab, selected, work, first);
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
  useEffect(() => {
    if (restore.current && data && !quote) {
      const node = document.getElementById(restore.current);
      if (node) {
        node.focus();
        restore.current = '';
      }
    }
  }, [data, quote]);
  const property = data?.properties.find((p) => p.id === data.property);
  useEffect(() => {
    if (!hotel && property && data?.operatorId === user) choose(property.id);
  }, [hotel, property, data?.operatorId, user, choose]);
  useWorkspaceScope({ propertyId: property?.id, propertyName: property?.name });
  const [visible, see] = useState(!document.hidden);
  useEffect(() => {
    const change = () => see(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  const deskActions = useDeskContinuity({
    property: hotel,
    user,
    active: visible && currentUser()?.id === user && isAuthenticated() && !state.isError,
    online,
    today: data?.today,
    booking: data?.selected,
    box: deskOutbox,
    uuid: () => crypto.randomUUID(),
    send: (path, body) => api('/api/v1' + path, { method: 'POST', body: JSON.stringify(body) }),
    refresh: () => recheck((n) => n + 1),
  });
  const continuity = deskActions.length > 0 && (
    <section aria-label="Communication and offline access" className="rx-continuity">
      {deskActions.map((c, i) =>
        c.run ? (
          <button key={i} onClick={c.run}>
            {c.label}
          </button>
        ) : c.set ? (
          <label key={i}>
            {c.label}
            <input
              autoComplete="off"
              type={c.private ? 'password' : 'text'}
              value={c.value}
              onChange={(e) => c.set?.(e.target.value)}
            />
          </label>
        ) : (
          <p key={i}>{c.label}</p>
        ),
      )}
    </section>
  );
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
        {!online && continuity}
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
          {data.paymentAlerts?.map((notice, i) => (
            <div role="status" key={i}>
              {notice}
            </div>
          ))}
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
      {data.layout && data.manage && continuity}
      {visible && online && data.layout && booking?.state === 'Departed' && (
        <Checkout
          key={'Checkout:' + user + hotel + booking.id}
          booking={booking.id}
          reference={booking.reference}
          send={(body) =>
            api('/api/v1/staff/reception/checkout-documents/' + data.property, {
              method: 'POST',
              cache: 'no-store',
              body: JSON.stringify(body),
            })
          }
          save={async (pdf) => {
            const bytes = Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0));
            if (pos) return pos.saveSummary(bytes.buffer, 'pdf', user, 'guest-folio');
            const a = document.createElement('a');
            a.download = 'guest-' + crypto.randomUUID() + '.pdf';
            a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
            return 'Issue recorded. Confirm the downloaded PDF before handover.';
          }}
        />
      )}
      {visible &&
        online &&
        data.layout &&
        booking &&
        ['In house', 'Confirmed'].includes(booking.state) && (
          <GuestFolio
            key={'GuestFolio:' + user + hotel + booking.id}
            booking={booking.id}
            reference={booking.reference}

            uuid={() => crypto.randomUUID()}
            send={(body) =>
              api('/api/v1/staff/reception/folio/' + data.property, {
                method: 'POST',
                cache: 'no-store',
                body: JSON.stringify(body),
              })
            }
          />
        )}
      {visible && online && data.layout && data.manage && booking?.state === 'In house' && (
        <Residence
          key={'Residence:' + user + hotel + booking.id}
          booking={booking.id}
          reference={booking.reference}
          refresh={() => void state.refetch()}
          uuid={() => crypto.randomUUID()}
          send={(body) =>
            api('/api/v1/staff/reception/residence/' + data.property, {
              method: 'POST',
              cache: 'no-store',
              body: JSON.stringify(body),
            })
          }
        />
      )}
      {visible && online && data.layout && data.manage && booking?.state === 'In house' && (
        <StayDocuments
          key={'StayDocuments:' + user + hotel + booking.id}
          booking={booking.id}
          reference={booking.reference}
          uuid={() => crypto.randomUUID()}
          send={(body) =>
            api('/api/v1/staff/reception/stay-documents/' + data.property, {
              method: 'POST',
              cache: 'no-store',
              body: JSON.stringify(body),
            })
          }
        />
      )}
      {visible &&
        online &&
        data.layout &&
        data.manage &&
        booking &&
        ['Held', 'Confirmed'].includes(booking.state) && (
          <Admission
            key={'Admission:' + user + hotel + booking.id + booking.state}
            reference={booking.reference}
            booking={booking.id}
            today={data.today}
            uuid={() => crypto.randomUUID()}
            refresh={() => void state.refetch()}
            send={(body) =>
              api('/api/v1/staff/reception/admission/' + data.property, {
                method: 'POST',
                cache: 'no-store',
                body: JSON.stringify(body),
              })
            }
          />
        )}
      {visible && online && data.layout && data.manage && data.selected && (
        <GuestRegister
          key={'GuestRegister:' + user + hotel + data.selected.id}
          booking={data.selected.id}
          send={(body) =>
            api('/api/v1/staff/reception/register/' + data.property, {
              method: 'POST',
              cache: 'no-store',
              body: JSON.stringify(body),
            })
          }
        />
      )}
      {!data.layout ? (
        <p role="status">
          Management must choose a reception layout in QR Admin under Booking &amp; Room Management
          before the workspace opens.
        </p>
      ) : (
        <>
          {data.manage && quote ? (
            <QuoteDesk
              {...quote}
              property={data.property}
              today={data.today}
              get={(path) => api<DeskQuote>('/api/v1' + path, { cache: 'no-store' })}
              save={(path, body) =>
                api('/api/v1' + path, { method: 'POST', body: JSON.stringify(body) })
              }
              uuid={() => crypto.randomUUID()}
              close={() => {
                restore.current = quote.target ? 'rx-change' : quote.walk ? 'rx-walk' : 'rx-new';
                launch(undefined);
              }}
              done={(id) => {
                restore.current = 'rx-drawer';
                launch(undefined);
                pick(id);
                find('');
                edit('');
                filter({});
                open('Today');
                recheck((n) => n + 1);
              }}
            />
          ) : (
            <>
              {data.manage && (
                <div className="rx-period">
                  <button id="rx-new" onClick={() => launch({ walk: false })}>
                    Enquiry and quote
                  </button>
                  <button id="rx-walk" onClick={() => launch({ walk: true })}>
                    Walk-in today
                  </button>
                </div>
              )}
              <nav aria-label="Reception">
                {deskSections
                  .filter((t) => t !== 'Guests' || data.guestAccess)
                  .map((t) => (
                    <button
                      key={t}
                      id={'rx-tab-' + t}
                      aria-pressed={t === tab}
                      onClick={() => {
                        restore.current = 'rx-tab-' + t;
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
                  {data.board ? (
                    <Board
                      board={data.board}
                      calendar={tab === 'Calendar'}
                      clock={clock}
                      move={(v) => {
                        restore.current = 'rx-board-heading';
                        move(v);
                      }}
                      pick={(id) => {
                        if (selected === id) document.getElementById('rx-drawer')?.focus();
                        else {
                          restore.current = 'rx-drawer';
                          pick(id);
                        }
                      }}
                    />
                  ) : list ? (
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
                      <h2 id="rx-drawer" tabIndex={-1}>
                        {booking.reference}
                      </h2>
                      {booking.detail?.expires && (
                        <strong role="timer">{holdClock(booking.detail.expires, clock)}</strong>
                      )}
                      {data.manage && quoteTarget(booking) && (
                        <button
                          id="rx-change"
                          onClick={() => launch({ walk: false, target: quoteTarget(booking) })}
                        >
                          Preview room or date change
                        </button>
                      )}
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
        </>
      )}
    </main>
  );
}
function GuestRegister(props: Omit<RegisterProps, 'deliver'>) {
  const [error, say] = useState('');
  const controls = useGuestRegister({
    ...props,
    deliver: async (name, content, mime) => {
      const a = document.createElement('a');
      const url = URL.createObjectURL(
        new Blob(
          [
            mime === 'application/json'
              ? content
              : Uint8Array.from(atob(content), (s) => s.charCodeAt(0)),
          ],
          { type: mime },
        ),
      );
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    },
  });
  return (
    <section aria-label="Guest register" className="rx-continuity">
      {controls.map((c, i) =>
        c.run ? (
          <button type="button" key={i} onClick={c.run}>
            {c.label}
          </button>
        ) : c.set ? (
          <label key={i}>
            {c.label}
            <input autoComplete="off" value={c.value} onChange={(e) => c.set?.(e.target.value)} />
          </label>
        ) : c.src ? (
          c.src.startsWith('data:image') ? (
            <img style={{ maxWidth: '100%' }} key={i} src={c.src} alt={c.label} />
          ) : (
            <iframe sandbox="" key={i} title={c.label} src={c.src} />
          )
        ) : c.upload ? (
          <label key={i}>
            {c.label}
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,application/pdf"
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                say('');
                c.upload?.([]);
                try {
                  if (files.length > 8 || files.reduce((n, v) => n + v.size, 0) > 4194304)
                    throw Error();
                  c.upload?.(
                    await Promise.all(
                      files.map(
                        (file) =>
                          new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(String(reader.result).split(',')[1]);
                            reader.onerror = reject;
                            reader.readAsDataURL(file);
                          }),
                      ),
                    ),
                  );
                } catch {
                  say('Choose up to eight files totalling 4 MiB.');
                }
              }}
            />
            {error}
          </label>
        ) : (
          <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} key={i}>
            {c.label}
          </span>
        ),
      )}
    </section>
  );
}
function Admission(props: AdmissionProps) {
  const controls = useAdmission(props);
  return (
    <section aria-label="Admission checks" className="rx-continuity">
      {controls.map((c, i) =>
        c.run ? (
          <button type="button" key={i} onClick={c.run}>
            {c.label}
          </button>
        ) : c.set ? (
          <label key={i}>
            {c.label}
            <input autoComplete="off" value={c.value} onChange={(e) => c.set?.(e.target.value)} />
          </label>
        ) : (
          <span key={i}>{c.label}</span>
        ),
      )}
    </section>
  );
}
function StayDocuments(props: Omit<IssueProps, 'print'>) {
  const controls = useStayDocuments({
    ...props,
    print: async (lines) => {
      const frame = document.createElement('iframe');
      frame.title = 'Stay document print job';
      frame.style.position = 'fixed';
      frame.style.left = '-10000px';
      document.body.appendChild(frame);
      try {
        const doc = frame.contentDocument!,
          view = frame.contentWindow!;
        doc.title = lines[1]!;
        doc.body.style.cssText = 'padding:24px;font:16px/1.5 sans-serif;overflow-wrap:anywhere';
        lines.forEach((line, i) => {
          const el = doc.createElement(i === 1 ? 'h1' : i === 2 ? 'h2' : 'p');
          el.textContent = line;
          doc.body.append(el);
        });
        view.focus();
        view.print();
      } finally {
        frame.remove();
      }
    },
  });
  return (
    <section aria-label="Stay documents" className="rx-continuity">
      {controls.map((c, i) =>
        c.run ? (
          <button type="button" key={i} onClick={c.run}>
            {c.label}
          </button>
        ) : c.set ? (
          <label key={i}>
            {c.label}
            <input value={c.value} autoComplete="off" onChange={(e) => c.set?.(e.target.value)} />
          </label>
        ) : (
          <span key={i}>{c.label}</span>
        ),
      )}
    </section>
  );
}

function Residence(props: ResidenceProps) {
  const controls = useResidence(props);
  return (
    <section aria-label="Changes in residence" className="rx-continuity">
      {controls.map((c, i) =>
        c.run ? (
          <button type="button" key={i} onClick={c.run}>
            {c.label}
          </button>
        ) : c.set ? (
          <label key={i}>
            {c.label}
            <input value={c.value} autoComplete="off" onChange={(e) => c.set?.(e.target.value)} />
          </label>
        ) : (
          <span key={i}>{c.label}</span>
        ),
      )}
    </section>
  );
}

function GuestFolio(props: FolioProps) {
  const controls = useFolio(props);
  return (
    <section aria-label="Guest folio" className="rx-continuity">
      {controls.map((c, i) =>
        c.run ? (
          <button type="button" key={i} onClick={c.run}>
            {c.label}
          </button>
        ) : c.set ? (
          <label key={i}>
            {c.label}
            <input value={c.value} autoComplete="off" onChange={(e) => c.set?.(e.target.value)} />
          </label>
        ) : (
          <span key={i}>{c.label}</span>
        ),
      )}
    </section>
  );
}

function Checkout(props: CheckoutProps) {
  const { buttons, busy, message } = useCheckout(props);
  return (
    <section aria-label="Checkout documents" className="rx-continuity">
      {buttons.map((b) => (
        <button key={b.label} disabled={busy} onClick={b.run}>
          {b.label}
        </button>
      ))}
      <p role="status">{message}</p>
    </section>
  );
}
