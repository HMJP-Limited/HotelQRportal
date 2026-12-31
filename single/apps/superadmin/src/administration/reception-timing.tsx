import { useState, useEffect } from 'react';
import { ownerApi } from '../api.js';
import { defaultDeskTiming } from '@hotelqr/contracts';
import './booking-inventory.css';
type Timing = typeof defaultDeskTiming;
type RecordSet = {
  revision: number;
  timing: Timing;
  history: { createdAt: string; reason: string; actorId: string }[];
};
const labels: Record<keyof Timing, string> = {
  holdMinutes: 'Show holds this many minutes before expiry',
  cleanMinutes: 'Cleaning or inspection from last room update',
  repairMinutes: 'Open-ended repair from start of block',
  handoverMinutes: 'Handover from creation when no deadline is set',
};
export function ReceptionTiming({ property }: { property: string }) {
  const path = '/api/v1/admin/reception-timing/' + property;
  const [record, load] = useState<RecordSet>(),
    [draft, edit] = useState<Timing>(),
    [reason, note] = useState(''),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  useEffect(() => {
    let active = true;
    ownerApi<RecordSet>(path)
      .then((r) => {
        if (active) {
          load(r);
          edit(r.timing);
        }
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
      <h2>Reception queue deadlines</h2>
      <p>
        Set review intervals in minutes. Existing transfer and repair deadlines take priority. These
        reminders never approve a payment, release a room or extend a hold.
      </p>
      <p role="status">
        {message ||
          (!record
            ? 'Loading…'
            : record.revision
              ? 'Published version ' + record.revision
              : 'Using standard intervals')}
      </p>
      {record && draft && (
        <>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy || reason.trim().length < 5) return;
              wait(true);
              try {
                await ownerApi(path, {
                  method: 'POST',
                  body: JSON.stringify({ revision: record.revision, timing: draft, reason }),
                });
                const fresh = await ownerApi<RecordSet>(path);
                load(fresh);
                edit(fresh.timing);
                note('');
                say('Saved version ' + fresh.revision);
              } catch (e) {
                say(String(e) + ' Review the published version before retrying.');
              } finally {
                wait(false);
              }
            }}
          >
            <fieldset disabled={busy}>
              {(Object.keys(labels) as (keyof Timing)[]).map((k) => (
                <label key={k}>
                  {labels[k]}
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    required
                    value={draft[k] || ''}
                    onChange={(e) => edit({ ...draft, [k]: Number(e.target.value) })}
                  />
                </label>
              ))}
              <label>
                Management decision reference
                <input
                  value={reason}
                  required
                  minLength={5}
                  maxLength={300}
                  onChange={(e) => note(e.target.value)}
                />
              </label>
              <button disabled={reason.trim().length < 5}>Publish deadlines</button>
            </fieldset>
          </form>
          <h3>Recent decisions</h3>
          {record.history.map((h) => (
            <p key={h.createdAt}>
              {new Date(h.createdAt).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })} WAT ·{' '}
              {h.actorId} · {h.reason}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
