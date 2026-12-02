import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plug, Send, ShieldCheck, MessageSquare, Check } from 'lucide-react';
import type { SmsChannelView, SmsProvider } from '@hotelqr/contracts';
import { SmsProviderConfigSchema } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import { useSettingsGuard } from './settings-studio.js';
import type { OwnerSection } from './navigation-data.js';
import {
  NotificationWorkspace,
  NotificationPanel,
  NotificationStatus,
  NotificationSetup,
  NotificationSecret,
  NotificationSaveBar,
  NotificationNotice,
  NotificationLoading,
  NotificationError,
  useNotificationDraft,
  notificationDate,
} from './notification-layout.js';
const providerNames = { termii: 'Termii', twilio: 'Twilio', africastalking: 'Africa’s Talking' };
export function SmsSettingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const url = `/api/v1/admin/properties/${propertyId}/notifications/sms`;
  const [notice, setNotice] = useState(''),
    [dirty, setDirty] = useState(false),
    [reset, setReset] = useState(0);
  const query = useQuery({
    queryKey: ['sms-channel', propertyId],
    retry: 1,
    queryFn: ({ signal }) => api<SmsChannelView>(url, { signal }),
    refetchOnWindowFocus: false,
  });
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api<{ message: string }>(url + '/' + path, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: async (data) => {
      setNotice(data.message);
      await query.refetch();
    },
  });
  useSettingsGuard(false, action.isPending);
  const row = query.data,
    connected = Boolean(row?.source === 'saved' && row.configuredProviders.includes(row.provider)),
    canTest = connected && !dirty && !action.isPending;
  return (
    <NotificationWorkspace
      page="notifications/sms"
      navigate={navigate}
      actions={
        <a className="ntf-button" href="#sms-test">
          <Send size={16} aria-hidden="true" />
          Test connection
        </a>
      }
      summary={[
        [
          'SMS notifications',
          <NotificationStatus key="status" ready={row?.enabled}>
            {row ? (row.enabled ? 'Enabled' : 'Delivery off') : 'Loading…'}
          </NotificationStatus>,
        ],
        ['Provider', row ? providerNames[row.provider] : '—'],
        ['Sender', row?.config.senderId || 'Not configured'],
        [
          'Connection',
          row?.source === 'environment'
            ? 'Deployment settings'
            : row?.verified
              ? 'Verified'
              : 'Verification needed',
        ],
      ]}
    >
      <NotificationError error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading SMS settings</button>
      )}
      {notice && <NotificationNotice>{notice}</NotificationNotice>}
      <NotificationError error={action.error} />
      {query.isPending && <NotificationLoading />}
      {row && (
        <>
          <NotificationSetup
            connected={connected}
            verified={row.verified}
            enabled={row.source === 'saved' && row.enabled}
          />
          {row.source === 'environment' && (
            <p className="ntf-notice">
              <ShieldCheck size={18} aria-hidden="true" />
              <span>
                SMS currently follows deployment settings. Saving a managed connection replaces
                those settings and keeps delivery off until verified.
              </span>
            </p>
          )}
          <div className="ntf-settings-layout">
            <div className="ntf-main-column">
              <NotificationPanel
                title="Provider connection"
                description="Configure your transactional SMS service and approved sender."
                icon={Plug}
                step="Step 1 · Connect"
                aside={
                  <NotificationStatus ready={row.verified}>
                    {row.verified ? 'Verified connection' : 'Verification needed'}
                  </NotificationStatus>
                }
              >
                <SmsEditor
                  key={`${row.revision}-${row.source}-${reset}`}
                  row={row}
                  url={url}
                  blocked={action.isPending}
                  changed={setDirty}
                  reset={() => {
                    setDirty(false);
                    setReset((v) => v + 1);
                  }}
                  saved={async () => {
                    setDirty(false);
                    setNotice(
                      'SMS settings saved. Verify changed connections before enabling delivery.',
                    );
                    await query.refetch();
                  }}
                />
              </NotificationPanel>
              <NotificationPanel
                id="sms-test"
                title="Send test SMS"
                description="Use a phone you control, then confirm the code you receive."
                icon={Send}
                step="Step 2 · Verify"
                className="ntf-test"
              >
                {dirty && (
                  <p className="ntf-helper">
                    Save or discard your connection changes before testing.
                  </p>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!canTest) return;
                    const fd = new FormData(e.currentTarget);
                    action.mutate({
                      path: 'test',
                      body: { phone: String(fd.get('phone')), message: String(fd.get('message')) },
                    });
                  }}
                >
                  <div className="ntf-form-grid">
                    <label>
                      Recipient number
                      <input
                        name="phone"
                        type="tel"
                        required
                        pattern="\+[1-9][0-9]{5,14}"
                        placeholder="+234…"
                      />
                      <small>Include the country code, for example +2348012345678.</small>
                    </label>
                    <label>
                      Message
                      <textarea
                        name="message"
                        maxLength={320}
                        rows={3}
                        placeholder="Optional custom test message"
                      />
                    </label>
                  </div>
                  <div className="ntf-actions">
                    <button className="ntf-primary" disabled={!canTest}>
                      {action.isPending && action.variables?.path === 'test'
                        ? 'Sending test…'
                        : 'Send test SMS'}
                      <Send size={15} aria-hidden="true" />
                    </button>
                    <small>Your provider may charge for this message.</small>
                  </div>
                </form>
                <div className="ntf-verification">
                  <div>
                    <h3>Confirm receipt</h3>
                    <p>
                      Enter the appended eight-digit code. Verification applies to this saved
                      connection.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!canTest) return;
                      action.mutate({
                        path: 'verify',
                        body: { code: String(new FormData(e.currentTarget).get('code')) },
                      });
                    }}
                  >
                    <label>
                      SMS verification code
                      <input
                        className="ntf-code-input"
                        name="code"
                        required
                        pattern="[0-9]{8}"
                        inputMode="numeric"
                        maxLength={8}
                        autoComplete="one-time-code"
                        placeholder="00000000"
                      />
                    </label>
                    <button disabled={!canTest}>
                      {action.isPending && action.variables?.path === 'verify'
                        ? 'Confirming…'
                        : 'Confirm SMS receipt'}
                    </button>
                  </form>
                </div>
              </NotificationPanel>
            </div>
            <aside className="ntf-side-column">
              <NotificationPanel title="Before you enable" icon={ShieldCheck}>
                <ul className="ntf-checklist">
                  <li>
                    <Check size={16} aria-hidden="true" />
                    <span>Get your sender ID or number approved by the provider.</span>
                  </li>
                  <li>
                    <Check size={16} aria-hidden="true" />
                    <span>Check your account balance and delivery coverage.</span>
                  </li>
                  <li>
                    <Check size={16} aria-hidden="true" />
                    <span>Confirm receipt, then enable delivery and save.</span>
                  </li>
                </ul>
                <p className="ntf-helper">Last receipt test: {notificationDate(row.testedAt)}</p>
              </NotificationPanel>
              <NotificationPanel
                title="Guest preferences"
                icon={MessageSquare}
                description="Guest SMS is sent only with consent."
              >
                <p className="ntf-helper">
                  Provider acceptance means a message was queued; it does not guarantee delivery to
                  the handset.
                </p>
              </NotificationPanel>
            </aside>
          </div>
        </>
      )}
    </NotificationWorkspace>
  );
}
function SmsEditor({
  row,
  url,
  blocked,
  changed,
  saved,
  reset,
}: {
  row: SmsChannelView;
  url: string;
  blocked: boolean;
  changed: (dirty: boolean) => void;
  saved: () => Promise<void>;
  reset: () => void;
}) {
  const [provider, setProvider] = useState(row.provider),
    [config, setConfig] = useState(row.config),
    [credential, setCredential] = useState(''),
    [enabled, setEnabled] = useState(row.source === 'saved' ? row.enabled : false),
    [connectionChanged, setConnectionChanged] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api(url, {
        method: 'PUT',
        body: JSON.stringify({
          provider,
          config,
          enabled,
          revision: row.revision,
          ...(credential ? { credential } : {}),
        }),
      }),
    onSuccess: async () => {
      draft.clear();
      await saved();
    },
  });
  const draft = useNotificationDraft(save.isPending, changed),
    busy = blocked || save.isPending;
  const change = (key: string, value: string) => {
    setConfig({ ...config, [key]: value });
    setConnectionChanged(true);
    setEnabled(false);
  };
  const verified = row.verified && row.source === 'saved' && !connectionChanged;
  return (
    <form
      onChangeCapture={draft.mark}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) save.mutate();
      }}
    >
      <NotificationError error={save.error} />
      <fieldset disabled={busy} className="ntf-form-section">
        <legend>Delivery provider</legend>
        <label>
          SMS provider
          <select
            value={provider}
            onChange={(e) => {
              const p = e.target.value as SmsProvider;
              setProvider(p);
              setConfig(row.configs[p] ?? SmsProviderConfigSchema.parse({ senderId: 'HotelQR' }));
              setCredential('');
              setConnectionChanged(true);
              setEnabled(false);
            }}
          >
            {Object.entries(providerNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <p className="ntf-helper">
          {provider === 'termii'
            ? 'Use your Termii account’s HTTPS base URL and transactional DND route.'
            : provider === 'twilio'
              ? 'Use your Twilio Account SID, Auth token and approved messaging number.'
              : 'Use your Africa’s Talking username, API key and approved sender ID.'}
        </p>
      </fieldset>
      <fieldset disabled={busy} className="ntf-form-section">
        <legend>{providerNames[provider]} connection</legend>
        <div className="ntf-form-grid">
          <label>
            Sender ID or number
            <input
              required
              value={config.senderId}
              maxLength={provider === 'termii' ? 11 : 30}
              minLength={provider === 'termii' ? 3 : 1}
              onChange={(e) => change('senderId', e.target.value)}
            />
          </label>
          {provider === 'twilio' && (
            <label>
              Account SID
              <input
                required
                value={config.accountSid}
                pattern="AC[0-9a-fA-F]{32}"
                onChange={(e) => change('accountSid', e.target.value)}
              />
            </label>
          )}
          {provider === 'africastalking' && (
            <label>
              Username
              <input
                required
                value={config.username}
                onChange={(e) => change('username', e.target.value)}
              />
            </label>
          )}
          {provider === 'termii' && (
            <>
              <label>
                Account base URL
                <input
                  required
                  type="url"
                  value={config.baseUrl}
                  onChange={(e) => change('baseUrl', e.target.value)}
                />
              </label>
              <label>
                Route
                <select value={config.channel} onChange={(e) => change('channel', e.target.value)}>
                  <option value="dnd">DND · transactional</option>
                </select>
              </label>
            </>
          )}
          <NotificationSecret
            key={provider}
            label={provider === 'twilio' ? 'Auth token' : 'API key'}
            autoComplete="new-password"
            minLength={8}
            maxLength={4096}
            required={!row.configuredProviders.includes(provider)}
            value={credential}
            placeholder={
              row.configuredProviders.includes(provider)
                ? 'Leave blank to keep saved credential'
                : 'Enter provider credential'
            }
            hint="Saved credentials stay encrypted and are never displayed."
            onChange={(e) => {
              setCredential(e.target.value);
              setConnectionChanged(true);
              setEnabled(false);
            }}
          />
        </div>
      </fieldset>
      <div className="ntf-activation">
        <div>
          <span className="ntf-kicker">Step 3 · Enable</span>
          <h3>SMS delivery</h3>
          <p>
            {verified
              ? 'Your saved connection is verified and ready for delivery.'
              : 'Save the connection and confirm a test SMS before enabling delivery.'}
          </p>
        </div>
        <label className="ntf-check">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy || !verified}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Enable SMS notifications
        </label>
      </div>
      <NotificationSaveBar
        dirty={draft.dirty}
        busy={busy}
        label="Save SMS settings"
        reset={() => {
          draft.clear();
          reset();
        }}
      />
    </form>
  );
}
