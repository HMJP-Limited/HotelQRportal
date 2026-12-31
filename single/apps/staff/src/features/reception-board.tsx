import { useEffect, useRef } from 'react';
import {
  quoteSources,
  roomLabel,
  eventLabel,
  shiftDay,
  holdClock,
  changeLabel,
  type RoomBoard,
  type RoomEvent,
} from '@hotelqr/contracts';
import { useDeskQuote, type QuoteProps } from '../lib/use-desk-quote.js';

export function Board({
  board,
  calendar,
  pick,
  move,
  clock,
}: {
  board: RoomBoard;
  calendar: boolean;
  pick: (id: string) => void;
  move: (day: string) => void;
  clock: number;
}) {
  const days = Array.from({ length: board.days }, (_, i) => shiftDay(board.start, i));
  const event = (e: RoomEvent) => {
    const text =
      eventLabel(e) + (e.kind === 'Held' && e.expires ? ' · ' + holdClock(e.expires, clock) : '');
    return e.booking ? (
      <button type="button" onClick={() => pick(e.booking!)}>
        {text}
      </button>
    ) : (
      <span>{text}</span>
    );
  };
  return (
    <div className="rx-board">
      <h2 tabIndex={-1} id="rx-board-heading">
        {calendar ? 'Reservation timeline' : 'Room grid'} · {board.rooms.length}
      </h2>
      {calendar && (
        <>
          <div className="rx-period">
            <button
              disabled={shiftDay(board.start, -board.days) < '1900-01-01'}
              onClick={() => move(shiftDay(board.start, -board.days))}
            >
              Previous {board.days} days
            </button>
            <label>
              First day
              <input
                type="date"
                min="1900-01-01"
                max="2199-12-31"
                value={board.start}
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid) move(e.target.value);
                }}
              />
            </label>
            <button onClick={() => move('')}>Today</button>
            <button disabled={board.end >= '2200-01-01'} onClick={() => move(board.end)}>
              Next {board.days} days
            </button>
          </div>
          <p>
            {board.start} to {board.end} · WAT. End dates are exclusive. Open stays can run past
            their estimated departure.
          </p>
        </>
      )}
      <div className={calendar ? 'rx-days' : 'rx-tiles'}>
        {board.rooms.map((r) =>
          calendar ? (
            <article key={r.id} aria-label={'Room ' + r.number}>
              <h3>Room {r.number}</h3>
              <div
                className="rx-track"
                aria-hidden="true"
                style={{ gridTemplateColumns: 'repeat(' + board.days + ',minmax(0,1fr))' }}
              >
                {days.map((day) => (
                  <small key={day}>{day.slice(8)}</small>
                ))}
                {r.events.map((e, i) => {
                  const left = days.filter((d) => d < e.start.slice(0, 10)).length + 1;
                  const right = e.end ? days.filter((d) => d < e.end!).length + 1 : board.days + 1;
                  return (
                    <div
                      key={i}
                      data-kind={e.kind}
                      style={{
                        gridColumn: left + ' / ' + Math.max(left + 1, right),
                        gridRow: i + 2,
                      }}
                    >
                      {i + 1}
                    </div>
                  );
                })}
              </div>
              {r.events.map((e, i) => (
                <div key={i} className="rx-event">
                  <b>{i + 1}</b>
                  {event(e)}
                </div>
              ))}
              {!r.events.length && <p>No recorded interval</p>}
            </article>
          ) : (
            <article key={r.id}>
              <h3>Room {r.number}</h3>
              <p>{roomLabel(r).split(' · ').slice(1).join(' · ')}</p>
              {r.next?.booking && (
                <button onClick={() => pick(r.next!.booking!)}>Open {r.next.reference}</button>
              )}
              {r.events
                .filter((e) => e.kind === 'Occupied' || e.kind === 'Blocked')
                .map((e, i) => (
                  <div key={i}>{event(e)}</div>
                ))}
            </article>
          ),
        )}
        {!board.rooms.length && <p>No rooms registered.</p>}
      </div>
    </div>
  );
}

export function QuoteDesk(p: QuoteProps) {
  const q = useDeskQuote(p),
    ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const inputs = (key: string, label: string) => (
    <label key={key}>
      {label}
      <input value={q.form[key] || ''} onChange={(e) => q.field(key, e.target.value)} />
    </label>
  );
  return (
    <section className="rx-quote" aria-label="Enquiry and quote">
      <h2 ref={ref} tabIndex={-1}>
        {p.target
          ? 'Preview change · ' + p.target.reference
          : p.walk
            ? 'Walk-in · arriving today'
            : 'Enquiry and quote'}
      </h2>
      <fieldset disabled={q.busy}>
        <button onClick={p.close}>Close quote</button>
        <div className="rx-split">
          <div>
            {q.dates.slice(0, q.compare ? 2 : 1).map((d, i) => (
              <div key={i}>
                <h3>Option {i + 1}</h3>
                {(['start', 'end'] as const).map((k) => (
                  <label key={k}>
                    {k === 'start' ? 'Arrival' : 'Departure'} {i + 1}
                    <input
                      type="date"
                      min={p.today}
                      value={d[k]}
                      onChange={(e) => q.change(i, k, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            ))}
            <label>
              Guests
              <input
                type="number"
                min={1}
                max={100}
                value={q.guests}
                onChange={(e) => q.setGuests(e.target.value)}
              />
            </label>
            <button aria-pressed={q.compare} onClick={() => q.setCompare(!q.compare)}>
              Compare dates
            </button>
            <button onClick={q.preview}>Check availability</button>
          </div>
          <div aria-live="polite">
            {!q.results.length && (
              <p>
                Check dates for live room options and total prices. A preview does not reserve a
                room.
              </p>
            )}
            {q.results.map((r, i) => (
              <div key={i}>
                <h3>
                  Option {i + 1} · {q.dates[i]!.start} → {q.dates[i]!.end}
                </h3>
                {!r.offers.length && <p>No available rooms for this stay.</p>}
                {r.offers.map((o) => (
                  <button
                    key={o.room + o.plan}
                    aria-pressed={q.selection?.offer === o}
                    onClick={() => q.pick({ offer: o, index: i })}
                  >
                    Room {o.number} · {o.plan} · {changeLabel(r, o)}
                    {o.restricted ? ' · Approval required' : ''}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        {q.selection && (
          <>
            <h3>
              Selected · Option {q.selection.index + 1} · Room {q.selection.offer.number} ·{' '}
              {changeLabel(q.results[q.selection.index]!, q.selection.offer)}
            </h3>
            {p.target ? (
              inputs('consentRef', 'Guest consent reference')
            ) : (
              <>
                <label>
                  Source
                  <select value={q.form.source} onChange={(e) => q.field('source', e.target.value)}>
                    {quoteSources.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                {inputs('reference', 'Booking reference')}
                {inputs('contactRef', 'Contact record code')}
                {inputs('termsRef', 'Terms record code')}
                {inputs('minutes', 'Hold minutes (5–1440)')}
              </>
            )}
            {inputs('reason', 'Reason for decision')}
            {p.target ? (
              <button disabled={q.selection.offer.restricted} onClick={() => q.submit('Amend')}>
                Confirm reviewed change
              </button>
            ) : (
              <>
                <button onClick={() => q.submit('Enquiry')}>Save enquiry</button>
                <button disabled={q.selection.offer.restricted} onClick={() => q.submit('Hold')}>
                  Place hold
                </button>
              </>
            )}
          </>
        )}
      </fieldset>
      {q.error && <p role="alert">{q.error}</p>}
    </section>
  );
}
