import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { pos } from '../../desktop/bridge.js';
import { api, download, fetchPrintPdf } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
type Room = {
  id: string;
  propertyId: string;
  number: string;
  property: { baseCurrency: string; timeZone: string };
  canDateStay: boolean;
  stays: {
    stayCharges?: {
      currency: string;
      revision: number;
      accommodation: number;
      other: number;
      paid: number;
    } | null;
    id: string;
    folioRef: string;
    source: string;
    window?: { expectedDeparture: string; revision: number };
    canCharge: boolean;
  }[];
};
type Charge = {
  id: string;
  number: string;
  outlet: string;
  status: string;
  currency: string;
  totalMinor: number;
  outstandingMinor: number;
  items: { name: string; quantity: number; amountMinor: number }[];
  postings: { id: string; status: string; amountMinor: number }[];
};
export function Folios() {
  const user = currentUser()!;
  const [roomId, pick] = useState(''),
    [notice, say] = useState(''),
    [busy, working] = useState(false),
    [destination, move] = useState('');
  const rooms = useQuery({
    queryKey: ['reception-rooms', user.id],
    queryFn: () => api<Room[]>('/api/v1/staff/reception/rooms'),
    refetchInterval: 15000,
  });
  const room = rooms.data?.find((r) => r.id === roomId),
    stay = room?.stays[0];
  const base = '/api/v1/staff/reception/stays/' + stay?.id;
  const charges = useQuery({
    queryKey: ['reception-folio', user.id, stay?.id],
    enabled: !!stay,
    queryFn: () => api<Charge[]>(base),
    refetchInterval: 15000,
  });
  async function send(url: string, method: string, body?: unknown) {
    working(true);
    say('');
    try {
      await api(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      say('Folio updated.');
      await rooms.refetch();
      if (stay) await charges.refetch();
      return true;
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not update folio.');
      return false;
    } finally {
      working(false);
    }
  }
  return (
    <section className="assisted-panel">
      <h2>Reception folios</h2>
      {notice && <p role="status">{notice}</p>}
      {rooms.isError && <p role="alert">Could not load rooms.</p>}
      <label>
        Room
        <select
          value={roomId}
          onChange={(e) => {
            pick(e.target.value);
            say('');
            move('');
          }}
        >
          <option value="">Select a room</option>
          {rooms.data?.map((r) => (
            <option key={r.id} value={r.id}>
              {r.number} · {r.stays.length ? 'Occupied' : 'Vacant'}
            </option>
          ))}
        </select>
      </label>
      {room && !stay && (
        <form
          className="assisted-editor"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            await send('/api/v1/admin/room-stays', 'POST', {
              roomId,
              folioRef: f.get('folio'),
              guestName: f.get('guest'),
              ...(f.get('departure') ? { expectedDeparture: f.get('departure') } : {}),
            });
          }}
        >
          <label>
            Guest name
            <input name="guest" required autoComplete="off" />
          </label>
          <label>
            Folio reference
            <input name="folio" required />
          </label>
          {room.canDateStay && (
            <label>
              Expected departure ({room.property.timeZone})
              <input type="datetime-local" name="departure" />
            </label>
          )}
          <p>
            Without a known departure this room cannot be reserved for later dates until checkout.
          </p>
          <button className="ops-button" disabled={busy}>
            Register stay
          </button>
        </form>
      )}
      {stay && (
        <>
          <strong>
            {stay.folioRef} · {stay.canCharge ? 'Room charges enabled' : 'Room charges blocked'}
          </strong>
          {stay.source !== 'desk_pilot' && (
            <>
              <p>
                Expected departure ·{' '}
                {stay.window
                  ? new Date(stay.window.expectedDeparture).toLocaleString('en-GB', {
                      timeZone: room.property.timeZone,
                    }) +
                    ' ' +
                    room.property.timeZone
                  : 'Unknown'}
                {stay.window && Date.parse(stay.window.expectedDeparture) <= Date.now()
                  ? ' · Overdue, review required'
                  : ''}
              </p>
              {room.canDateStay && (
                <form
                  className="assisted-editor"
                  key={stay.id + '-departure-' + stay.window?.revision}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void send(base, 'POST', {
                      action: 'departure',
                      expectedDeparture: f.get('departure'),
                      revision: stay.window?.revision ?? 0,
                      reason: f.get('reason'),
                    });
                  }}
                >
                  <label>
                    Revised departure ({room.property.timeZone})
                    <input type="datetime-local" required name="departure" />
                  </label>
                  <label>
                    Reason or approval reference
                    <input required name="reason" minLength={5} maxLength={300} />
                  </label>
                  <button className="ops-button" disabled={busy}>
                    Update departure
                  </button>
                </form>
              )}
            </>
          )}
          <details key={stay.id + '-' + (stay.stayCharges?.revision ?? 0)}>
            <summary>Guest folio · A4 PDF</summary>
            <form
              className="assisted-editor"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const amount = (key: string) => Math.round(Number(f.get(key)) * 100);
                await send(base + '/statement', 'POST', {
                  accommodation: amount('accommodation'),
                  other: amount('other'),
                  paid: amount('paid'),
                  currency: room!.property.baseCurrency,
                  revision: stay.stayCharges?.revision ?? 0,
                });
              }}
            >
              <p>
                Enter verified PMS totals for this entire stay in {room!.property.baseCurrency}.
                HotelQR adds posted orders separately. These amounts only appear on the statement.
              </p>
              {(['accommodation', 'other', 'paid'] as const).map((field) => (
                <label key={field}>
                  {
                    {
                      accommodation: 'Accommodation',
                      other: 'Other charges excluding HotelQR orders',
                      paid: 'Payments and deposits in the PMS',
                    }[field]
                  }
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="21474836.47"
                    name={field}
                    required
                    defaultValue={
                      stay.stayCharges
                        ? (stay.stayCharges[field] / 100).toFixed(2)
                        : field === 'accommodation'
                          ? ''
                          : '0.00'
                    }
                  />
                </label>
              ))}
              <button type="submit" className="ops-button" disabled={busy}>
                Save statement amounts
              </button>
            </form>
            {stay.stayCharges && (
              <button
                className="ops-button"
                disabled={busy}
                onClick={async () => {
                  working(true);
                  try {
                    if (pos) {
                      const { blob } = await fetchPrintPdf(base + '/folio.pdf');
                      say(
                        await pos.saveSummary(
                          await blob.arrayBuffer(),
                          'pdf',
                          user.id,
                          'guest-folio',
                        ),
                      );
                    } else await download(base + '/folio.pdf');
                  } catch (e) {
                    say(e instanceof Error ? e.message : 'Folio unavailable.');
                  } finally {
                    working(false);
                  }
                }}
              >
                Download saved folio
              </button>
            )}
          </details>
          {charges.isError && <p role="alert">Could not load room postings.</p>}
          {charges.data?.length === 0 && <p>No room charges for this stay.</p>}
          {charges.data?.map((c) => (
            <details key={c.id}>
              <summary>
                {c.number} · {c.outlet} · {c.currency} {(c.totalMinor / 100).toFixed(2)}
              </summary>
              <ul>
                {c.items.map((i, n) => (
                  <li key={n}>
                    {i.quantity} × {i.name}
                    <span>{(i.amountMinor / 100).toFixed(2)}</span>
                  </li>
                ))}
              </ul>
              <p>
                {c.postings.map((p) => p.status).join(', ') || 'Awaiting posting'} · Outstanding{' '}
                {c.currency} {(c.outstandingMinor / 100).toFixed(2)}
              </p>
            </details>
          ))}
          <button
            className="ops-button"
            disabled={busy}
            onClick={() =>
              void send(base, 'POST', { action: 'charging', canCharge: !stay.canCharge })
            }
          >
            {stay.canCharge ? 'Block future room charges' : 'Allow room charges'}
          </button>
          <label>
            Move to vacant room
            <select value={destination} onChange={(e) => move(e.target.value)}>
              <option value="">Select destination</option>
              {rooms.data
                ?.filter((r) => r.propertyId === room.propertyId && !r.stays.length)
                .map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.number}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="ops-button"
            disabled={!destination || busy}
            onClick={async () => {
              if (
                await send(base, 'POST', {
                  action: 'move',
                  roomId: destination,
                  requestId: crypto.randomUUID(),
                })
              ) {
                pick(destination);
                move('');
              }
            }}
          >
            Move stay
          </button>
          <button
            className="ops-button"
            disabled={
              busy || !charges.isSuccess || charges.data.some((c) => c.outstandingMinor > 0)
            }
            onClick={() => {
              if (window.confirm('Check out this stay and stop room charging?'))
                void send('/api/v1/admin/room-stays/' + roomId + '?stayId=' + stay.id, 'DELETE');
            }}
          >
            Check out stay
          </button>
        </>
      )}
    </section>
  );
}
