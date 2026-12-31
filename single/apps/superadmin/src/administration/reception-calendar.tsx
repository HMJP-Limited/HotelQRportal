import { useState, useEffect } from 'react';
import { ownerApi } from '../api.js';
import './booking-inventory.css';
type Settings = {
  revision: number;
  calendar: { days: number; order: string };
  history: { reason: string; actorId: string; createdAt: string }[];
};
export function ReceptionCalendar({ property }: { property: string }) {
  const path = '/api/v1/admin/reception-calendar/' + property;
  const [record, load] = useState<Settings>(),
    [reason, note] = useState(''),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  useEffect(() => {
    let active = true;
    ownerApi<Settings>(path)
      .then((r) => {
        if (active) load(r);
      })
      .catch((e) => {
        if (active) say(String(e));
      });
    return () => {
      active = false;
    };
  }, [path]);
  return (
    <section className="booking-register">
      <h2>Reservation calendar</h2>
      <p>
        Choose the span and room order for reception. Room and date changes require a price preview
        and a guest consent reference.
      </p>
      <p role="status">
        {message ||
          (!record
            ? 'Loading…'
            : record.revision
              ? 'Published version ' + record.revision
              : 'Using standard display settings')}
      </p>
      {record && (
        <>
          <fieldset disabled={busy}>
            <label>
              Days shown
              <select
                value={record.calendar.days}
                onChange={(e) =>
                  load({
                    ...record,
                    calendar: { ...record.calendar, days: Number(e.target.value) },
                  })
                }
              >
                {[3, 7, 14].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              Room order
              <select
                value={record.calendar.order}
                onChange={(e) =>
                  load({ ...record, calendar: { ...record.calendar, order: e.target.value } })
                }
              >
                <option value="number">Room number</option>
                <option value="floor">Floor then room number</option>
              </select>
            </label>
            <label>
              Management decision reference
              <input maxLength={300} value={reason} onChange={(e) => note(e.target.value)} />
            </label>
            <button
              disabled={reason.trim().length < 5}
              onClick={async () => {
                wait(true);
                try {
                  await ownerApi(path, {
                    method: 'POST',
                    body: JSON.stringify({
                      calendar: record.calendar,
                      revision: record.revision,
                      reason,
                    }),
                  });
                  const r = await ownerApi<Settings>(path);
                  load(r);
                  note('');
                  say('Published version ' + r.revision);
                } catch (e) {
                  say(String(e));
                } finally {
                  wait(false);
                }
              }}
            >
              Publish calendar settings
            </button>
          </fieldset>
          <h3>Recent changes</h3>
          {record.history.map((h) => (
            <p key={h.createdAt}>
              {h.createdAt} · {h.actorId} · {h.reason}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
