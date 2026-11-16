import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReportEmailView } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import { ownerIdentity } from '../auth.js';
import { AdminDialog } from './dialog.js';
import type { OwnerSection } from './navigation-data.js';
import {
  NotificationWorkspace,
  NotificationError as Message,
  useNotificationDraft,
} from './notification-layout.js';
const endpoint = '/api/v1/reports';
export function EmailSettingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const client = useQueryClient();
  const [notice, setNotice] = useState(''),
    [secret, setSecret] = useState<{ secret: string; url: string; signature: string } | null>(null);
  const query = useQuery({
    queryKey: ['report-channel', propertyId],
    queryFn: () => api<ReportEmailView>(`${endpoint}/properties/${propertyId}/channel`),
  });
  const action = useMutation({
    mutationFn: ({ suffix, body }: { suffix: string; body?: unknown }) =>
      api<Record<string, unknown>>(`${endpoint}/properties/${propertyId}/${suffix}`, {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      }),
    onSuccess: async (data) => {
      if (data.secret) setSecret(data as unknown as typeof secret);
      setNotice(typeof data.message === 'string' ? data.message : 'Connection updated.');
      await client.invalidateQueries({ queryKey: ['report-channel', propertyId] });
    },
  });
  const row = query.data;
  return (
    <NotificationWorkspace
      page="notifications/email"
      navigate={navigate}
      summary={[
        ['Email notifications', row ? (row.enabled ? 'Enabled' : 'Disabled') : 'Loading…'],
        ['Provider', (row?.provider ?? 'SMTP').toUpperCase()],
        ['Sender email', row?.fromEmail || 'Not configured'],
        [
          'Connection',
          row?.testedAt && row.testedRevision === row.revision ? 'Verified' : 'Not verified',
        ],
      ]}
    >
      <Message error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading email settings</button>
      )}
      {notice && (
        <p className="ntf-notice" role="status">
          {notice}
        </p>
      )}
      <Message error={action.error} />
      {row && (
        <>
          <section className="ntf-panel">
            <h2>Provider connection</h2>
            <p>
              Set the delivery service and sender for this hotel. Saved credentials stay encrypted;
              leave a credential blank to retain it.
            </p>
            <EmailEditor
              key={row.revision}
              row={row}
              inline
              close={() => {}}
              saved={() => {
                setNotice(
                  'Email settings saved. Test changed connections before enabling delivery.',
                );
                void query.refetch();
              }}
            />
          </section>
          <section className="ntf-panel ntf-test">
            <h2>Send test email</h2>
            <p>
              Use the saved connection. The test goes to your signed-in account and includes a
              verification code.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                action.mutate({
                  suffix: 'channel/test',
                  body: { subject: String(fd.get('subject')), message: String(fd.get('message')) },
                });
              }}
            >
              <div className="ntf-form-grid">
                <label>
                  Recipient email
                  <input type="email" readOnly value={ownerIdentity()?.email ?? ''} />
                </label>
                <label>
                  Subject
                  <input
                    name="subject"
                    required
                    maxLength={150}
                    defaultValue="HotelQR email connection test"
                  />
                </label>
              </div>
              <label>
                Message
                <textarea
                  name="message"
                  maxLength={1000}
                  rows={3}
                  placeholder="Optional custom test message"
                />
              </label>
              <button className="ntf-primary" disabled={action.isPending}>
                Send test email
              </button>
            </form>
            <hr />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                action.mutate({
                  suffix: 'channel/verify',
                  body: { code: String(new FormData(e.currentTarget).get('code')) },
                });
              }}
            >
              <label>
                Connection test code
                <input
                  name="code"
                  required
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                  maxLength={8}
                  autoComplete="one-time-code"
                />
              </label>
              <button disabled={action.isPending}>Confirm connection test</button>
            </form>
          </section>
          <section className="ntf-panel">
            <h2>Delivery events</h2>
            <p>
              Email delivery, bounces and complaints are tracked separately from outbound hotel
              webhooks. Provider events must be authenticated.
            </p>
            {(row.provider ?? 'smtp') === 'smtp' ? (
              <button
                disabled={action.isPending || !row.host}
                onClick={() => {
                  if (
                    window.confirm(
                      'Rotate the signed email event secret? Update your adapter with the new secret.',
                    )
                  )
                    action.mutate({ suffix: 'channel/webhook-secret' });
                }}
              >
                Configure signed adapter events
              </button>
            ) : (
              <>
                <p>
                  {row.nativeWebhookConfigured
                    ? 'Provider event secret configured.'
                    : 'Set the provider event secret in the connection form above.'}
                </p>
                <code>{row.nativeWebhookUrl}</code>
              </>
            )}
            <p>
              <a
                href="/reports/deliveries"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('reports/deliveries');
                }}
              >
                Open report delivery history
              </a>
            </p>
          </section>
        </>
      )}
      <aside className="ntf-panel">
        <h2>Report recipients</h2>
        <p>
          Manage report permissions, recipient preferences and private storage separately from email
          credentials.
        </p>
        <a
          href="/reports/recipients"
          onClick={(e) => {
            e.preventDefault();
            navigate('reports/recipients');
          }}
        >
          Manage report recipients
        </a>
      </aside>
      {secret && (
        <AdminDialog title="Email event secret · shown once" close={() => setSecret(null)}>
          <p>Save this secret securely before closing.</p>
          <code className="rpt-key">{secret.secret}</code>
          <p>{secret.url}</p>
          <p>{secret.signature}</p>
          <button onClick={() => setSecret(null)}>I have saved the secret</button>
        </AdminDialog>
      )}
    </NotificationWorkspace>
  );
}
function EmailEditor({
  row,
  close,
  saved,
  inline = false,
}: {
  row: ReportEmailView;
  close: () => void;
  saved: () => void;
  inline?: boolean;
}) {
  const dirty = useNotificationDraft();
  const [provider, setProvider] = useState(row.provider ?? 'smtp'),
    [enabled, setEnabled] = useState(row.enabled),
    [webhook, setWebhook] = useState(''),
    [showSecret, setShowSecret] = useState(false);
  const save = useMutation({
    mutationFn: (body: unknown) =>
      api(`${endpoint}/properties/${row.propertyId}/channel`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: saved,
  });
  const labels = { smtp: 'SMTP', resend: 'Resend API', brevo: 'Brevo API' };
  const callback = (
    row.nativeWebhookUrl ??
    `${window.location.origin}${endpoint}/provider-events/${row.propertyId}/${provider}`
  ).replace(/\/(smtp|resend|brevo)$/, '/' + provider);
  const form = (
    <form
      className="rpt-form"
      onChangeCapture={(e) => {
        dirty();
        if (
          ['host', 'port', 'fromName', 'fromEmail', 'username', 'password', 'apiKey'].includes(
            (e.target as unknown as HTMLInputElement).name,
          )
        )
          setEnabled(false);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const password = String(fd.get('password') ?? ''),
          apiKey = String(fd.get('apiKey') ?? '');
        const port = Number(fd.get('port') ?? 587);
        save.mutate({
          provider,
          fromName: String(fd.get('fromName')),
          fromEmail: String(fd.get('fromEmail')),
          enabled,
          revision: row.revision,
          ...(provider === 'smtp'
            ? {
                host: String(fd.get('host')),
                port,
                secure: port === 465,
                username: String(fd.get('username')),
                ...(password ? { password } : {}),
              }
            : {
                ...(apiKey ? { apiKey } : {}),
                ...(webhook ? { nativeWebhookSecret: webhook } : {}),
              }),
        });
      }}
    >
      <Message error={save.error} />
      <p>
        Save the connection, send a test, confirm the code received at your account email, then
        enable delivery. Changing the provider, sender or credentials requires a new test.
        Previously saved API keys are kept encrypted for their own provider.
      </p>
      <label>
        Email provider
        <select
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value as typeof provider);
            setEnabled(false);
            setWebhook('');
          }}
        >
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="rpt-form-grid">
        <label>
          Sender name
          <input name="fromName" required defaultValue={row.fromName} />
        </label>
        <label>
          Verified sender email
          <input name="fromEmail" type="email" required defaultValue={row.fromEmail} />
        </label>
      </div>
      {provider === 'smtp' ? (
        <>
          <p>
            Connect any transactional service with a TLS SMTP relay, including provider-specific
            SMTP services. Use its SMTP credentials; an HTTP API key may be different.
          </p>
          <div className="rpt-form-grid">
            <label>
              SMTP host
              <input name="host" required defaultValue={row.host} autoComplete="off" />
            </label>
            <label>
              TLS port
              <select name="port" defaultValue={row.port}>
                <option value={587}>587 · STARTTLS</option>
                <option value={465}>465 · Implicit TLS</option>
                <option value={2525}>2525 · STARTTLS</option>
              </select>
            </label>
            <label>
              SMTP username
              <input name="username" required defaultValue={row.username} autoComplete="off" />
            </label>
            <label>
              SMTP password
              <input
                name="password"
                type="password"
                required={!row.passwordConfigured}
                autoComplete="new-password"
                placeholder={row.passwordConfigured ? 'Leave blank to keep saved password' : ''}
              />
            </label>
          </div>
        </>
      ) : (
        <>
          <label>
            {labels[provider]} key
            <input
              key={provider}
              name="apiKey"
              type="password"
              autoComplete="new-password"
              required={!row.configuredApiProviders?.includes(provider)}
              placeholder={
                row.configuredApiProviders?.includes(provider)
                  ? 'Leave blank to keep this provider’s saved API key'
                  : 'Paste the provider API key'
              }
            />
          </label>
          <fieldset>
            <legend>Delivery events · optional</legend>
            <p>
              {provider === 'resend'
                ? 'Create a Resend webhook for delivered, bounced, complained and failed events, then paste its signing secret here.'
                : 'Create a transactional Brevo webhook for delivered, hard bounce, invalid email, spam, blocked and error events. Configure Bearer token authentication using the same secret entered here.'}
            </p>
            <label>
              Provider webhook URL
              <input readOnly value={callback} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <label>
              {provider === 'resend'
                ? 'Resend webhook signing secret'
                : 'Brevo webhook Bearer token'}
              <input
                type={showSecret ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={provider === 'brevo' ? 32 : 24}
                maxLength={512}
                value={webhook}
                onChange={(e) => setWebhook(e.target.value)}
                placeholder={
                  provider === 'resend'
                    ? 'whsec_… · leave blank to retain a saved secret'
                    : 'Use a strong shared token · leave blank to retain it'
                }
              />
            </label>
            <div className="rpt-actions">
              <button type="button" onClick={() => setShowSecret((v) => !v)}>
                {showSecret ? 'Hide entered secret' : 'Show entered secret'}
              </button>
              {provider === 'brevo' && (
                <button
                  type="button"
                  onClick={() => {
                    const bytes = crypto.getRandomValues(new Uint8Array(32));
                    setWebhook(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
                    setShowSecret(true);
                  }}
                >
                  Generate Bearer token
                </button>
              )}
            </div>
            <p>
              Secrets are encrypted and never returned after saving. Existing webhook secrets remain
              available for authenticated events from previously used providers.
            </p>
            <a
              href={
                provider === 'resend'
                  ? 'https://resend.com/docs/webhooks/verify-webhooks-requests'
                  : 'https://developers.brevo.com/docs/secured-webhooks'
              }
              target="_blank"
              rel="noreferrer"
            >
              Provider webhook documentation
            </a>
          </fieldset>
        </>
      )}
      <label className="rpt-check">
        <input
          name="enabled"
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        Enable email notifications
      </label>
      <div className="rpt-actions">
        <button className="rpt-primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save email provider'}
        </button>
        {!inline && (
          <button type="button" onClick={close} disabled={save.isPending}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
  return inline ? (
    form
  ) : (
    <AdminDialog title="Email provider settings" close={close} busy={save.isPending} drawer>
      {form}
    </AdminDialog>
  );
}
