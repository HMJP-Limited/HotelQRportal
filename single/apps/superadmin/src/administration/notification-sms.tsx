import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { SmsChannelView, SmsProvider } from '@hotelqr/contracts';
import { SmsProviderConfigSchema } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import type { OwnerSection } from './navigation-data.js';
import {
  NotificationWorkspace,
  NotificationError,
  useNotificationDraft,
} from './notification-layout.js';
export function SmsSettingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const url = `/api/v1/admin/properties/${propertyId}/notifications/sms`;
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['sms-channel', propertyId],
    queryFn: () => api<SmsChannelView>(url),
  });
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api<{ message: string }>(url + '/' + path, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (data) => {
      setNotice(data.message);
      void query.refetch();
    },
  });
  const row = query.data;
  return (
    <NotificationWorkspace
      page="notifications/sms"
      navigate={navigate}
      summary={[
        ['SMS notifications', row ? (row.enabled ? 'Enabled' : 'Disabled') : 'Loading…'],
        ['Provider', row?.provider.toUpperCase() || 'Not configured'],
        ['Sender', row?.config.senderId || 'Not configured'],
        [
          'Connection',
          row?.source === 'environment'
            ? 'Deployment configuration'
            : row?.verified
              ? 'Verified'
              : 'Not verified',
        ],
      ]}
    >
      <NotificationError error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading SMS settings</button>
      )}
      {notice && (
        <p className="ntf-notice" role="status">
          {notice}
        </p>
      )}
      <NotificationError error={action.error} />
      {row && (
        <section className="ntf-panel">
          <h2>Provider connection</h2>
          <p>
            Connect Termii, Twilio or Africa’s Talking. Test and confirm receipt before enabling a
            saved connection. Guest messages continue to require SMS consent.
          </p>
          <SmsEditor
            key={row.revision + row.source}
            row={row}
            url={url}
            saved={() => {
              setNotice('SMS settings saved.');
              void query.refetch();
            }}
          />
        </section>
      )}
      <section className="ntf-panel ntf-test">
        <h2>Send test SMS</h2>
        <p>
          Use a phone you control, in international format. The provider may charge for this
          message. A verification code is appended to confirm receipt.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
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
          <button className="ntf-primary" disabled={action.isPending || row?.source !== 'saved'}>
            Send test SMS
          </button>
        </form>
        <hr />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate({
              path: 'verify',
              body: { code: String(new FormData(e.currentTarget).get('code')) },
            });
          }}
        >
          <label>
            SMS verification code
            <input
              name="code"
              required
              pattern="[0-9]{8}"
              inputMode="numeric"
              maxLength={8}
              autoComplete="one-time-code"
            />
          </label>
          <button disabled={action.isPending || row?.source !== 'saved'}>
            Confirm SMS receipt
          </button>
        </form>
      </section>
    </NotificationWorkspace>
  );
}
function SmsEditor({ row, url, saved }: { row: SmsChannelView; url: string; saved: () => void }) {
  const dirty = useNotificationDraft();
  const [provider, setProvider] = useState(row.provider),
    [config, setConfig] = useState(row.config),
    [credential, setCredential] = useState(''),
    [enabled, setEnabled] = useState(row.source === 'saved' ? row.enabled : false),
    [changed, setChanged] = useState(false);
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
    onSuccess: saved,
  });
  const change = (key: string, value: string) => {
    setConfig({ ...config, [key]: value });
    setChanged(true);
    setEnabled(false);
  };
  return (
    <form
      onChangeCapture={dirty}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <NotificationError error={save.error} />
      <div className="ntf-form-grid">
        <label>
          SMS provider
          <select
            value={provider}
            onChange={(e) => {
              const p = e.target.value as SmsProvider;
              setProvider(p);
              setConfig(row.configs[p] ?? SmsProviderConfigSchema.parse({ senderId: 'HotelQR' }));
              setCredential('');
              setChanged(true);
              setEnabled(false);
            }}
          >
            <option value="termii">Termii</option>
            <option value="twilio">Twilio</option>
            <option value="africastalking">Africa’s Talking</option>
          </select>
        </label>
        <label className="ntf-check">
          <input
            type="checkbox"
            checked={enabled}
            disabled={changed || !row.verified}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Enable SMS notifications
        </label>
      </div>
      <fieldset>
        <legend>
          {provider === 'africastalking'
            ? 'Africa’s Talking'
            : provider === 'twilio'
              ? 'Twilio'
              : 'Termii'}{' '}
          connection
        </legend>
        <div className="ntf-form-grid">
          <label>
            Sender ID or number
            <input
              required
              value={config.senderId}
              maxLength={30}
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
          <label>
            {provider === 'twilio' ? 'Auth token' : 'API key'}
            <input
              key={provider}
              type="password"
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
              onChange={(e) => {
                setCredential(e.target.value);
                setChanged(true);
                setEnabled(false);
              }}
            />
          </label>
        </div>
      </fieldset>
      <p className="ntf-notice">
        Saved credentials are never returned to your browser. Changing a connection disables it
        until a new receipt test is confirmed. SMS delivery depends on provider sender approval and
        available balance.
      </p>
      <button className="ntf-primary" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save SMS settings'}
      </button>
    </form>
  );
}
