import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { AccessPage, type AccessNavigation } from './access-ui.js';
import './hotel-view.css';

const switches = {
  enabled: 'Enable Hotel View for this property',
  controls: 'Allow executive actions with fresh MFA',
  exports: 'Allow generation and download of reports',
  alertChanges: 'Order changes and exemptions',
  alertStock: 'Low stock balances',
  alertPayments: 'Pending and failed payments',
};
const fields = {
  delay: ['Order delay in minutes', 1, 240],
  stock: ['Low stock at or below', 0, 99999],
  cancellation: ['Cancellation value in whole currency units', 0, 100000000],
  shortage: ['Cash shortage in whole currency units', 0, 100000000],
} as const;
type Settings = Record<keyof typeof switches, boolean> & Record<keyof typeof fields, number>;
type Device = { id: string; label: string; seen: string; blocked: boolean; linked: boolean };
export function HotelView({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: AccessNavigation;
}) {
  const path = '/api/v1/superadmin/hotel-view/' + propertyId;
  const [draft, set] = useState<Settings>();
  const [notice, tell] = useState('');
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<{ settings: Settings; devices: Device[]; configured: boolean }>(path),
  });
  const change = useMutation({
    mutationFn: (data: unknown) => ownerApi(path, { method: 'POST', body: JSON.stringify(data) }),
    onMutate: () => tell(''),
    onSuccess: async (_, data) => {
      if (data && typeof data === 'object' && 'settings' in data) set(undefined);
      await q.refetch();
      tell('Hotel View updated.');
    },
  });
  const s = draft ?? q.data?.settings;
  return (
    <AccessPage
      title="Hotel View"
      section="access/hotel-view"
      description="Owner reports and remote decisions. Staff app access stays separate."
      navigate={navigate}
    >
      <div className="hv-device">
        <div>
          <h3>Hotel View for Android</h3>
          <p>
            Version 1.0.0 · Android 11 or newer. Use your owner credentials and authenticator. Store
            and share reports only on trusted devices.
          </p>
        </div>
        <a className="policy-primary" href="/downloads/Hotel-View-1.0.0.apk" download>
          Download APK
        </a>
      </div>
      {q.isPending && <div role="status">Loading settings…</div>}
      {(change.error || q.error) && (
        <p role="alert" className="form-error">
          {(change.error ?? q.error)?.message}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {s && (
        <form
          className="hv-settings"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate({ settings: s });
          }}
        >
          <div>
            <h3>Owner access and alerts</h3>
            <p>
              Changes apply to the selected hotel. Turning off access prevents new server requests.
              Exported files cannot be recalled.
            </p>
            {(Object.keys(switches) as (keyof typeof switches)[]).map((k) => (
              <label className="hv-switch" key={k}>
                <input
                  type="checkbox"
                  checked={s[k]}
                  onChange={(e) => set({ ...s, [k]: e.target.checked })}
                />
                {switches[k]}
              </label>
            ))}
          </div>
          <div>
            <h3>Exception thresholds</h3>
            {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
              <label key={k}>
                {fields[k][0]}
                <input
                  type="number"
                  required
                  min={fields[k][1]}
                  max={fields[k][2]}
                  value={Number.isNaN(s[k]) ? '' : s[k]}
                  onChange={(e) => set({ ...s, [k]: e.target.valueAsNumber })}
                />
              </label>
            ))}
            <button className="policy-primary" disabled={!draft || change.isPending}>
              Save owner settings
            </button>
          </div>
        </form>
      )}
      <section>
        <h3>Firebase notifications</h3>
        <p>
          Download google-services.json from Firebase project settings for Android app
          <strong> com.hotelqr.hotelview</strong>. Select it below and confirm with MFA. Only the
          Android client configuration is saved. Never upload a service-account key.
        </p>
        <div className="hv-device">
          <label>
            {q.data?.configured
              ? 'Configured · Replace configuration'
              : 'Choose Android configuration'}
            <input
              type="file"
              accept=".json,application/json"
              disabled={change.isPending || !q.data}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  if (file.size > 262144) throw Error();
                  const doc = JSON.parse(await file.text());
                  const client = doc.client.find(
                    (v: { client_info?: { android_client_info?: { package_name?: string } } }) =>
                      v.client_info?.android_client_info?.package_name === 'com.hotelqr.hotelview',
                  );
                  if (doc.private_key || !client) throw Error();
                  change.mutate({
                    firebase: {
                      projectId: doc.project_info.project_id,
                      senderId: doc.project_info.project_number,
                      appId: client.client_info.mobilesdk_app_id,
                      apiKey: client.api_key[0].current_key,
                    },
                  });
                } catch {
                  tell('Select the Firebase Android JSON for com.hotelqr.hotelview.');
                }
              }}
            />
          </label>
          {q.data?.configured && (
            <button
              disabled={change.isPending}
              className="policy-secondary"
              onClick={() => {
                if (confirm('Disconnect Firebase for Hotel View at this property?'))
                  change.mutate({ firebase: null });
              }}
            >
              Disconnect Firebase
            </button>
          )}
        </div>
        <p>
          Enable Device notifications in the app profile and allow Android notifications. Background
          delivery requires a screen lock and an active session.
        </p>
      </section>
      <section>
        <h3>My Hotel View installations</h3>
        <p>
          Blocking signs this installation out for all your hotels. Unblocking requires a new login.
          Reinstalling creates a new installation ID.
        </p>
        {q.data?.devices.length === 0 && <p>No registered installations yet.</p>}
        {q.data?.devices.map((d) => (
          <div className="hv-device" key={d.id}>
            <div>
              <strong>{d.label}</strong> ·{' '}
              {d.blocked ? 'Blocked' : d.linked ? 'Registered' : 'Signed out'}
              <p>
                Last seen {new Date(d.seen).toLocaleString()} · {d.id.slice(0, 8)}
              </p>
            </div>
            <button
              className="policy-secondary"
              disabled={change.isPending}
              onClick={() => {
                if (confirm((d.blocked ? 'Unblock ' : 'Block and sign out ') + d.label + '?'))
                  change.mutate({ device: d.id, block: !d.blocked });
              }}
            >
              {d.blocked ? 'Unblock' : 'Block and sign out'}
            </button>
          </div>
        ))}
      </section>
    </AccessPage>
  );
}
