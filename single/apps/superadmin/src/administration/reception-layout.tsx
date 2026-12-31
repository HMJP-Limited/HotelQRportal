import { ReceptionPractice } from './reception-practice';
import { useState, useEffect } from 'react';
import { ownerApi } from '../api.js';
import './booking-inventory.css';
type Settings = {
  layout: '08' | '12' | null;
  revision: number;
  history: { actorId: string; createdAt: string; reason: string; after: { layout: string } }[];
};
export function ReceptionLayout({ property }: { property: string }) {
  const path = '/api/v1/admin/reception-workspace/' + property;
  const [data, set] = useState<Settings>(),
    [layout, pick] = useState(''),
    [reason, note] = useState(''),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  useEffect(() => {
    let active = true;
    ownerApi<Settings>(path)
      .then((r) => {
        if (active) {
          set(r);
          pick(r.layout ?? '');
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
      <ReceptionPractice />
      <h2>Reception layout</h2>
      <p>
        Choose a layout before opening reception. Narrow screens use a compact view and retain this
        selection.
      </p>
      <p role="status">
        {message ||
          (!data
            ? 'Loading settings…'
            : data.layout
              ? 'Published layout ' + data.layout + ' · v' + data.revision
              : 'Reception is awaiting management selection.')}
      </p>
      {data && (
        <>
          <fieldset disabled={busy}>
            {[
              [
                '08',
                'Split-Screen Booking Desk',
                'Booking list and selected reservation side by side.',
              ],
              ['12', 'Adaptive Hybrid Reception', 'Selected reservation above a full-width diary.'],
            ].map(([id, label, hint]) => (
              <label key={id}>
                <div>
                  <input
                    name="layout"
                    type="radio"
                    value={id}
                    checked={layout === id}
                    onChange={() => pick(id!)}
                  />
                  <b>
                    {id} · {label}
                  </b>
                </div>
                {hint}
              </label>
            ))}
            <label>
              Management decision reference
              <input value={reason} onChange={(e) => note(e.target.value)} maxLength={300} />
            </label>
            <button
              disabled={!layout || layout === data.layout || reason.trim().length < 5}
              onClick={async () => {
                wait(true);
                try {
                  await ownerApi(path, {
                    method: 'POST',
                    body: JSON.stringify({ layout, reason, revision: data.revision }),
                  });
                  const fresh = await ownerApi<Settings>(path);
                  set(fresh);
                  pick(fresh.layout ?? '');
                  note('');
                  say('');
                } catch (e) {
                  say(String(e));
                } finally {
                  wait(false);
                }
              }}
            >
              Publish layout
            </button>
          </fieldset>
          <details>
            <summary>Recent changes</summary>
            {data.history.map((h) => (
              <p key={h.createdAt}>
                {h.createdAt} · {h.after.layout} · {h.actorId} · {h.reason}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
