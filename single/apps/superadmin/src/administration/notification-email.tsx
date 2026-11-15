import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, ShieldCheck, Send, CheckCircle2, ArrowUpRight, Settings2 } from 'lucide-react';
import type { ReportEmailView } from '@hotelqr/contracts';
import { reportDate } from '@hotelqr/report-ui';
import { ownerApi as api } from '../api.js';
import { AdminDialog } from './dialog.js';
import type { OwnerSection } from './navigation-data.js';
import './reports-redesign.css';
const endpoint = '/api/v1/reports';
function Message({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="rpt-message rpt-message--error">
      {error.message}
    </p>
  ) : null;
}
export function EmailSettingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (section: OwnerSection) => void;
}) {
  return (
    <div className="owner-page rpt-page rpt-workspace">
      <header className="rpt-hero">
        <div>
          <span className="rpt-eyebrow">
            <Mail aria-hidden="true" />
            Notification settings
          </span>
          <h1>Email settings</h1>
          <p>Connect your email service, verify your sender and keep delivery working reliably.</p>
        </div>
        <a
          className="rpt-button"
          href="/reports/deliveries"
          onClick={(e) => {
            e.preventDefault();
            navigate('reports/deliveries');
          }}
        >
          Delivery history
          <ArrowUpRight aria-hidden="true" />
        </a>
      </header>
      <section className="rpt-setup-path" aria-label="Email setup steps">
        {[
          [Settings2, '1. Connect', 'Choose SMTP, Resend or Brevo.'],
          [Send, '2. Send a test', 'Receive a code at your account email.'],
          [CheckCircle2, '3. Confirm & enable', 'Confirm receipt, then enable notifications.'],
        ].map(([Icon, title, copy]) => {
          const Symbol = Icon as typeof Mail;
          return (
            <div key={String(title)}>
              <Symbol aria-hidden="true" />
              <div>
                <strong>{String(title)}</strong>
                <p>{String(copy)}</p>
              </div>
            </div>
          );
        })}
      </section>
      <EmailConnection propertyId={propertyId} />
      <aside className="rpt-guidance">
        <ShieldCheck aria-hidden="true" />
        <div>
          <h2>One verified connection</h2>
          <p>
            SMTP supports compatible transactional providers. Resend and Brevo also support native
            API delivery. Changing the sender or connection requires a new test. Report access and
            recipient preferences are managed separately in Reports.
          </p>
          <a
            href="/reports/recipients"
            onClick={(e) => {
              e.preventDefault();
              navigate('reports/recipients');
            }}
          >
            Manage report recipients
            <ArrowUpRight aria-hidden="true" />
          </a>
        </div>
      </aside>
    </div>
  );
}
function EmailConnection({ propertyId }: { propertyId: string }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false),
    [notice, setNotice] = useState(''),
    [secret, setSecret] = useState<{ secret: string; url: string; signature: string } | null>(null);
  const query = useQuery({
    queryKey: ['report-channel', propertyId],
    queryFn: () => api<ReportEmailView>(`${endpoint}/properties/${propertyId}/channel`),
  });
  const action = useMutation({
    mutationFn: ({ suffix, body }: { suffix: string; body?: unknown }) =>
      api<Record<string, unknown>>(`${endpoint}/properties/${propertyId}/${suffix}`, {
        method: 'POST',
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    onSuccess: async (data) => {
      if (data.secret) setSecret(data as unknown as typeof secret);
      setNotice(typeof data.message === 'string' ? data.message : 'Connection updated.');
      await client.invalidateQueries({ queryKey: ['report-channel'] });
    },
  });
  const row = query.data;
  return (
    <section className="rpt-card">
      <div className="rpt-toolbar">
        <div>
          <h2>Email connection</h2>
          <p>Your active provider, sender identity and delivery verification.</p>
        </div>
        <button disabled={!row} onClick={() => setEditing(true)}>
          Configure email provider
        </button>
      </div>
      <Message error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading email settings</button>
      )}
      <Message error={action.error} />
      {notice && (
        <p role="status" className="rpt-message">
          {notice}
        </p>
      )}
      {query.isLoading ? (
        <p role="status">Loading channel settings…</p>
      ) : (
        row && (
          <>
            <div className="rpt-summary">
              <section>
                <span>Email notifications</span>
                <strong>{row.enabled ? 'Enabled' : 'Disabled'}</strong>
                <small>
                  {(row.provider ?? 'smtp').toUpperCase()} ·{' '}
                  {row.fromEmail || 'No sender configured'}
                </small>
              </section>
              <section>
                <span>Email connection</span>
                <strong>
                  {row.testedAt && row.testedRevision === row.revision
                    ? 'Verified'
                    : 'Not verified'}
                </strong>
                <small>{reportDate(row.testedAt)}</small>
              </section>
            </div>
            <p>
              Choose SMTP, Resend API or Brevo API with a verified sender. Configure SPF, DKIM and
              DMARC for that sender domain. Credentials are encrypted and are never returned to the
              browser.
            </p>
            <div className="rpt-actions">
              <button
                disabled={action.isPending || (!row.host && (row.provider ?? 'smtp') === 'smtp')}
                onClick={() => action.mutate({ suffix: 'channel/test' })}
              >
                Send connection test to my email
              </button>
              {(row.provider ?? 'smtp') === 'smtp' && (
                <button
                  disabled={action.isPending || !row.host}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Rotate the signed email event secret? Existing event integrations must be updated.',
                      )
                    )
                      action.mutate({ suffix: 'channel/webhook-secret' });
                  }}
                >
                  Configure signed adapter events
                </button>
              )}
            </div>
            {(row.provider ?? 'smtp') !== 'smtp' && (
              <section className="rpt-message">
                <h3>{row.provider === 'resend' ? 'Resend' : 'Brevo'} delivery events</h3>
                <p>
                  {row.nativeWebhookConfigured
                    ? 'Provider webhook secret configured. Delivery history will update when authenticated events arrive.'
                    : 'Configure the provider webhook secret to receive delivered, bounced and complaint events.'}
                </p>
                <code className="rpt-key">{row.nativeWebhookUrl}</code>
                <button onClick={() => setEditing(true)}>Configure provider events</button>
              </section>
            )}
            <form
              className="rpt-actions"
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
                  required
                  name="code"
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                  maxLength={8}
                  autoComplete="one-time-code"
                />
              </label>
              <button disabled={action.isPending}>Confirm connection test</button>
            </form>
            {secret && (
              <section className="rpt-message">
                <h3>Email event secret · shown once</h3>
                <p>
                  Store this secret securely in your provider event adapter. Only signed delivered,
                  bounced and complained events are accepted.
                </p>
                <code className="rpt-key">{secret.secret}</code>
                <p className="rpt-key">{secret.url}</p>
                <p>{secret.signature}</p>
                <button onClick={() => setSecret(null)}>Hide secret</button>
              </section>
            )}
          </>
        )
      )}
      {editing && row && (
        <EmailEditor
          row={row}
          close={() => setEditing(false)}
          saved={() => {
            setEditing(false);
            void query.refetch();
          }}
        />
      )}
    </section>
  );
}
function EmailEditor({
  row,
  close,
  saved,
}: {
  row: ReportEmailView;
  close: () => void;
  saved: () => void;
}) {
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
  return (
    <AdminDialog title="Email provider settings" close={close} busy={save.isPending} drawer>
      <form
        className="rpt-form"
        onChangeCapture={(e) => {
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
                      setWebhook(
                        Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''),
                      );
                      setShowSecret(true);
                    }}
                  >
                    Generate Bearer token
                  </button>
                )}
              </div>
              <p>
                Secrets are encrypted and never returned after saving. Existing webhook secrets
                remain available for authenticated events from previously used providers.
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
          <button type="button" onClick={close} disabled={save.isPending}>
            Cancel
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}
