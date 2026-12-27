import { useState, useEffect } from 'react';
import { ownerApi as api } from '../api.js';
type Config = { profile: string; grants: string[]; revision: number };
export function OversightAccess({ property, user }: { property: string; user: string }) {
  const path = '/api/v1/staff/oversight/' + property + '/permissions/' + user;
  const [value, set] = useState<Config>(),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  useEffect(() => {
    let live = true;
    void api<Config>(path)
      .then((v) => {
        if (!Array.isArray(v?.grants)) throw new Error('Invalid reporting permissions');
        if (live) set(v);
      })
      .catch(() => say('Reporting access unavailable.'));
    return () => {
      live = false;
    };
  }, [path]);
  return (
    <fieldset disabled={busy}>
      <legend>Reporting access</legend>
      {value && (
        <>
          <p>
            Applies to assigned outlets in the Staff Portal and POS. These profiles grant reporting
            access only. To remove operational duties, edit the role below and choose Director.
            Custom replaces inherited reporting rights. Super admins retain access.
          </p>
          <select
            aria-label="Reporting profile"
            value={value.profile}
            onChange={(e) => set({ ...value, profile: e.target.value })}
          >
            <option value="default">Use assigned roles</option>
            <option value="supervisor">Supervisor · transactions</option>
            <option value="director">Director reports · keeps existing duties</option>
            <option value="custom">Custom · selected rights only</option>
          </select>
          <p>Additional rights</p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))',
              gap: 12,
            }}
          >
            {Object.entries({
              transactions: 'Transaction Centre',
              god: 'God View',
              tax: 'Tax reports',
              prepare: 'Prepare tax register',
              file: 'Record filing & payment',
              nrs: 'NRS operations',
              export: 'Print and export',
            }).map(([key, title]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={value.grants.includes(key)}
                  onChange={(e) =>
                    set({
                      ...value,
                      grants: e.target.checked
                        ? [...value.grants, key]
                        : value.grants.filter((x) => x !== key),
                    })
                  }
                />{' '}
                {title}
              </label>
            ))}
          </div>
          <p>
            Tax operations require hotel-wide tax access. Order changes still require transaction
            privileges.
          </p>
          <button
            type="button"
            onClick={async () => {
              wait(true);
              try {
                set(await api<Config>(path, { method: 'PUT', body: JSON.stringify(value) }));
                say('Reporting access saved.');
              } catch (e) {
                say(String(e));
              } finally {
                wait(false);
              }
            }}
          >
            Save reporting access
          </button>
        </>
      )}
      <span role="status">{message}</span>
    </fieldset>
  );
}
