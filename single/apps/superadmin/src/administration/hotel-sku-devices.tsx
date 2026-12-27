import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Smartphone } from 'lucide-react';
import { ownerApi } from '../api.js';
import { useAccessMutation, accessDate } from './access-ui.js';

const policies = {
  standard: 'Follow hotel policy',
  approved: 'Approved devices only',
  disabled: 'Disable Hotel SKU',
};
type Mode = keyof typeof policies;
type Status = 'pending' | 'approved' | 'blocked';
const groups = { red: 'Drinks & Wine', blue: 'Food & Meals', other: 'Personal Care' };
type Preset = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  background: string;
  shadow: boolean;
};
type Photography = { version: number; values: Record<keyof typeof groups, Preset> };
type Change =
  | ({ action: 'photography' } & Photography)
  | { action: 'access'; previous: Mode; mode: Mode }
  | { action: 'approve' | 'block'; previous: Status; device: string }
  | { action: 'signout'; device: string; session: string };
interface Management {
  photography?: Photography;
  mode: Mode;
  property: { name: string; approvedMobileOnly: boolean };
  devices: {
    id: string;
    status: Status;
    version?: string;
    lastUser: string | null;
    seenAt: string;
    sessions: { id: string; user: { name: string }; expiresAt: string }[];
  }[];
  history: {
    id: string;
    createdAt: string;
    targetId: string;
    action:
      | 'hotel_sku.approve'
      | 'hotel_sku.block'
      | 'hotel_sku.signout'
      | 'hotel_sku.access'
      | 'hotel_sku.photography';
    after: { operator: string; mode: Mode | null };
  }[];
}
const events = {
  'hotel_sku.photography': 'Updated camera presets for',
  'hotel_sku.approve': 'Approved device',
  'hotel_sku.block': 'Blocked device',
  'hotel_sku.signout': 'Ended session on',
  'hotel_sku.access': 'Changed access to',
};
export function HotelSkuDevices({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/superadmin/mobile/' + propertyId + '/hotel-sku';
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Management>(path),
    refetchInterval: 30_000,
  });
  const change = useAccessMutation(
    (body: Change) => ownerApi(path, { method: 'POST', body: JSON.stringify(body) }),
    async () => {
      await query.refetch();
    },
  );
  function confirmChange(body: Change, prompt: string) {
    if (window.confirm(prompt)) void change.run(body);
  }
  const data = query.data;
  const sessions = data?.devices.reduce((total, d) => total + d.sessions.length, 0);
  const locked = change.isPending || query.isError;
  return (
    <>
      {data?.photography && (
        <details className="sw-box sw-sku-setup">
          <summary>Camera presets · Hotel SKU 1.4+</summary>
          <p>
            Set minimum margins as percentages of the square photo. The app keeps the original
            proportions. Changes apply after the phone refreshes its catalogue.
          </p>
          <form
            key={propertyId + ':' + data.photography.version}
            onSubmit={(event) => {
              event.preventDefault();
              if (!data.photography) return;
              const fields = new FormData(event.currentTarget);
              const values = { ...data.photography.values };
              for (const key of Object.keys(groups) as (keyof typeof groups)[]) {
                const read = (name: string) => String(fields.get(key + '-' + name));
                values[key] = {
                  top: Number(read('top')),
                  bottom: Number(read('bottom')),
                  left: Number(read('left')),
                  right: Number(read('right')),
                  background: read('background'),
                  shadow: read('shadow') === 'on',
                };
              }
              confirmChange(
                { action: 'photography', version: data.photography.version, values },
                'Update camera presets for ' + data.property.name + '?',
              );
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,245px),1fr))',
                gap: 16,
              }}
            >
              {(Object.keys(groups) as (keyof typeof groups)[]).map((key) => {
                const preset = data.photography!.values[key];
                return (
                  <fieldset key={key} style={{ minWidth: 0, padding: 16, borderRadius: 12 }}>
                    <legend>{groups[key]}</legend>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                        <label key={side} style={{ textTransform: 'capitalize' }}>
                          {side} %
                          <input
                            style={{ width: '100%' }}
                            type="number"
                            name={key + '-' + side}
                            required
                            min={0}
                            max={35}
                            defaultValue={preset[side]}
                          />
                        </label>
                      ))}
                    </div>
                    <label>
                      Background
                      <select name={key + '-background'} defaultValue={preset.background}>
                        <option value="transparent">Transparent</option>
                        <option value="white">White</option>
                        <option value="warm">Warm neutral</option>
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        name={key + '-shadow'}
                        defaultChecked={preset.shadow}
                      />{' '}
                      Soft shadow
                    </label>
                  </fieldset>
                );
              })}
            </div>
            <button type="submit" disabled={locked}>
              Save camera presets
            </button>
          </form>
        </details>
      )}
      <div className="sw-box sw-sku-access">
        <div className="sw-line">
          <h2>App access{data && ' · ' + data.property.name}</h2>
          <button
            type="button"
            disabled={query.isFetching || change.isPending}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
        </div>
        {query.isLoading && (
          <div className="sw-loading" role="status" aria-label="Loading Hotel SKU devices" />
        )}
        {query.isError && (
          <p role="alert">Could not refresh device access. Refresh to try again.</p>
        )}
        {data && (
          <>
            <div className="sw-tabs" role="group" aria-label="Hotel SKU access policy">
              {(Object.keys(policies) as Mode[]).map((mode) => (
                <button
                  type="button"
                  key={mode}
                  aria-pressed={mode === data.mode}
                  disabled={locked}
                  onClick={() => {
                    if (mode !== data.mode)
                      confirmChange(
                        { action: 'access', mode, previous: data.mode },
                        mode === 'disabled'
                          ? 'Disable Hotel SKU and end all Hotel SKU sessions for this property?'
                          : mode === 'approved'
                            ? 'Require approval and end sessions on unapproved Hotel SKU devices?'
                            : 'Use the hotel mobile approval policy for Hotel SKU?',
                      );
                  }}
                >
                  {policies[mode]}
                </button>
              ))}
            </div>
            <p>
              {data.mode === 'disabled'
                ? 'Hotel SKU sign-in is disabled for this property.'
                : data.mode === 'approved'
                  ? 'New phones must be approved here before staff can sign in.'
                  : data.property.approvedMobileOnly
                    ? 'The hotel requires approval for all mobile devices, including Hotel SKU.'
                    : 'The hotel allows sign-in on pending devices. Blocked devices cannot sign in.'}{' '}
              These controls apply only to Hotel SKU.
            </p>
          </>
        )}
        {change.isError && <p role="alert">{change.error.message}</p>}
        {change.isSuccess && <p role="status">Hotel SKU access updated.</p>}
      </div>
      {data && (
        <>
          <div className="sw-box sw-sku-access">
            <div className="sw-line">
              <h2>Hotel SKU devices ({data.devices.length})</h2>
              <span>
                {sessions} active {sessions === 1 ? 'session' : 'sessions'}
              </span>
            </div>
            {!data.devices.length && (
              <p>
                No phones registered yet. Sign in on a phone to see it here, including any request
                for approval.
              </p>
            )}
            {data.devices.map((d) => {
              const code = d.id.slice(0, 8);
              return (
                <article key={d.id} className="sw-sku-device">
                  <div className="sw-line">
                    <strong>
                      <Smartphone size={16} aria-hidden="true" /> {code} · {d.status}
                      {d.version && ' · v' + d.version}
                    </strong>
                    <div className="sw-tabs">
                      {d.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() =>
                            confirmChange(
                              { action: 'approve', device: d.id, previous: d.status },
                              'Approve Hotel SKU device ' + code + ' for this property?',
                            )
                          }
                        >
                          {d.status === 'blocked' ? 'Unblock and approve' : 'Approve'}
                        </button>
                      )}
                      {d.status !== 'blocked' && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() =>
                            confirmChange(
                              { action: 'block', device: d.id, previous: d.status },
                              'Block device ' + code + ' and end all its Hotel SKU sessions?',
                            )
                          }
                        >
                          Block
                        </button>
                      )}
                    </div>
                  </div>
                  <p>
                    Last user · {d.lastUser || 'Unknown'} · Last seen {accessDate(d.seenAt)}
                  </p>
                  {d.sessions.map((s) => (
                    <div className="sw-line" key={s.id}>
                      <span>
                        {s.user.name} · Session expires {accessDate(s.expiresAt)}
                      </span>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() =>
                          confirmChange(
                            { action: 'signout', device: d.id, session: s.id },
                            'Sign out ' + s.user.name + ' on ' + code + '?',
                          )
                        }
                      >
                        Sign out
                      </button>
                    </div>
                  ))}
                </article>
              );
            })}
          </div>
          <details className="sw-box sw-sku-setup">
            <summary>Recent app activity</summary>
            {!data.history.length && <p>No access changes recorded.</p>}
            {data.history.map((h) => (
              <div className="sw-line" key={h.id}>
                <span>
                  {h.after.operator} · {events[h.action]}{' '}
                  {h.after.mode ? policies[h.after.mode] : h.targetId.slice(0, 8)}
                </span>
                <time dateTime={h.createdAt}>{accessDate(h.createdAt)}</time>
              </div>
            ))}
          </details>
        </>
      )}
    </>
  );
}
