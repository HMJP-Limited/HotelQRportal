import { useState, useEffect } from 'react';
import { ownerApi } from '../api.js';
import './booking-inventory.css';
type Settings = {
  revision: number;
  channels?: string[];
  topics?: string[];
  minutes?: number;
  stations?: string[];
  rooms?: string[];
  draft?: boolean;
  emergency?: boolean;
  allocations: { station: string; room: string; actor: string; until: string; permit: string }[];
  history: { actorId: string; reason: string; createdAt: string }[];
};
export function ReceptionPolicy({
  property,
  page,
}: {
  property: string;
  page: 'messages' | 'offline';
}) {
  const path = '/api/v1/admin/reception-policy/' + property + '/' + page;
  const [data, set] = useState<Settings>(),
    [reason, note] = useState(''),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  const [lists, edit] = useState<Record<string, string>>({});
  function loaded(r: Settings) {
    set(r);
    edit({
      topics: r.topics?.join(', ') || '',
      stations: r.stations?.join(', ') || '',
      rooms: r.rooms?.join(', ') || '',
    });
  }
  useEffect(() => {
    let live = true;
    ownerApi<Settings>(path)
      .then((r) => {
        if (live) loaded(r);
      })
      .catch((e) => {
        if (live) say(String(e));
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (!data) return <p>{message || 'Loading…'}</p>;
  const split = (name: string) =>
    Array.from(
      new Set(
        lists[name]
          ?.split(',')
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    );
  const list = (name: string, label: string) => (
    <label>
      {label}
      <textarea
        value={lists[name] || ''}
        onChange={(e) => edit({ ...lists, [name]: e.target.value })}
      />
    </label>
  );
  async function publish(permit?: string) {
    if (!data) return;
    const input = permit
      ? { page: 'release', permit, reason }
      : {
          page,
          revision: data.revision,
          reason,
          ...(page === 'messages'
            ? { channels: data.channels, topics: split('topics') }
            : {
                stations: split('stations'),
                rooms: split('rooms'),
                minutes: data.minutes,
                draft: data.draft,
                emergency: data.emergency,
              }),
        };
    wait(true);
    try {
      await ownerApi(path, { method: 'POST', body: JSON.stringify(input) });
      loaded(await ownerApi<Settings>(path));
      note('');
      say('Decision recorded.');
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="booking-register">
      <h2>{page === 'offline' ? 'Controlled offline operations' : 'Guest messages'}</h2>
      <p role="status">
        Version {data.revision} · {message}
      </p>
      <fieldset disabled={busy}>
        {page === 'messages' ? (
          <>
            <p>
              Record manual service messages and evidence by booking. Marketing consent is
              independent. Validate provider permission before sending externally. An empty list
              disables new grants and service logs.
            </p>
            {['Phone', 'Email', 'WhatsApp', 'SMS'].map((v) => (
              <label key={v}>
                <input
                  type="checkbox"
                  checked={data.channels?.includes(v) ?? false}
                  onChange={(e) =>
                    set({
                      ...data,
                      channels: e.target.checked
                        ? [...(data.channels || []), v]
                        : data.channels?.filter((x) => x !== v),
                    })
                  }
                />
                {v}
              </label>
            ))}
            {list('topics', 'Approved topic codes, comma separated (e.g. Arrival, Reminder)')}
          </>
        ) : (
          <>
            <p>
              Empty station list disables offline preparation. Assign reception permissions
              separately. Keep the desk open. Only one protected submission may await
              acknowledgement per operator and hotel on each device. No offline payments.
            </p>
            {list('stations', 'Approved station IDs from Reception, comma separated')}
            <label>
              Maximum minutes within the shift
              <input
                type="number"
                min={5}
                max={480}
                value={data.minutes}
                onChange={(e) => set({ ...data, minutes: Number(e.target.value) })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={data.draft}
                onChange={(e) => set({ ...data, draft: e.target.checked })}
              />
              Allow provisional walk-in enquiries
            </label>
            <label>
              <input
                type="checkbox"
                checked={data.emergency}
                onChange={(e) => set({ ...data, emergency: e.target.checked })}
              />
              Allow exclusive emergency arrivals
            </label>
            {list('rooms', 'Eligible room numbers, comma separated')}
            <p>
              Reconcile outstanding devices before changing settings. Policy changes stop old
              submissions. Expiry alone never releases a room.
            </p>
          </>
        )}
        <label>
          Management decision or verified vacancy evidence
          <input maxLength={300} value={reason} onChange={(e) => note(e.target.value)} />
        </label>
        <button disabled={reason.trim().length < 5} onClick={() => void publish()}>
          Publish settings
        </button>
        {data.allocations.map((a) => (
          <div key={a.permit}>
            <p>
              Room {a.room} · Operator {a.actor} · Station {a.station} · Expires{' '}
              {new Date(+a.until).toISOString()}
            </p>
            <button
              disabled={reason.trim().length < 5 || Date.now() < +a.until}
              onClick={() => {
                if (
                  window.confirm(
                    'Have you verified physical vacancy and reconciled the station and its pending records?',
                  )
                )
                  void publish(a.permit);
              }}
            >
              Reconcile unused allocation
            </button>
          </div>
        ))}
      </fieldset>
      <h3>Recent decisions</h3>
      {data.history.map((h) => (
        <p key={h.createdAt}>
          {h.createdAt} · {h.actorId} · {h.reason}
        </p>
      ))}
    </section>
  );
}
