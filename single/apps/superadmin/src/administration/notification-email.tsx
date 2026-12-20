import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Webhook, Plug, Send, ShieldCheck, Bell, ArrowUpRight, Check } from 'lucide-react';
import type { ReportEmailView } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import { ownerIdentity } from '../auth.js';
import { AdminDialog } from './dialog.js';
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
  NotificationError as Message,
  useNotificationDraft,
  notificationDate,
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
    [dirty, setDirty] = useState(false),
    [reset, setReset] = useState(0),
    [secret, setSecret] = useState<{ secret: string; url: string; signature: string } | null>(null);
  const query = useQuery({
    queryKey: ['report-channel', propertyId],
    retry: 1,
    queryFn: ({ signal }) =>
      api<ReportEmailView>(`${endpoint}/properties/${propertyId}/channel`, { signal }),
    refetchOnWindowFocus: false,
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
  useSettingsGuard(false, action.isPending);
  const row = query.data,
    verified = Boolean(row?.testedAt && row.testedRevision === row.revision),
    connected = Boolean(
      row?.fromEmail &&
      (row.provider === 'smtp' ? row.host && row.passwordConfigured : row.apiKeyConfigured),
    );
  const canTest = connected && !dirty && !action.isPending;
  return (
    <NotificationWorkspace
      page="notifications/email"
      navigate={navigate}
      actions={
        <a className="ntf-button" href="#email-test">
          <Send size={16} aria-hidden="true" />
          Test connection
        </a>
      }
      summary={[
        [
          'Email notifications',
          <NotificationStatus key="status" ready={row?.enabled}>
            {row ? (row.enabled ? 'Enabled' : 'Delivery off') : 'Loading…'}
          </NotificationStatus>,
        ],
        [
          'Provider',
          row ? { smtp: 'SMTP', resend: 'Resend API', brevo: 'Brevo API' }[row.provider] : '—',
        ],
        ['Sender email', row?.fromEmail || 'Not configured'],
        ['Last verification', notificationDate(verified ? row?.testedAt : null)],
      ]}
    >
      <Message error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading email settings</button>
      )}
      {notice && <NotificationNotice>{notice}</NotificationNotice>}
      <Message error={action.error} />
      {query.isPending && <NotificationLoading />}
      {row && (
        <>
          <NotificationSetup connected={connected} verified={verified} enabled={row.enabled} />
          <div className="ntf-settings-layout">
            <div className="ntf-main-column">
              <NotificationPanel
                title="Provider connection"
                description="This connection and sender apply to all hotel email, including invitations, password resets, reports and order notifications."
                icon={Plug}
                step="Step 1 · Connect"
                aside={
                  <NotificationStatus ready={verified}>
                    {verified ? 'Verified connection' : 'Verification needed'}
                  </NotificationStatus>
                }
              >
                <EmailEditor
                  key={`${row.revision}-${reset}`}
                  row={row}
                  blocked={action.isPending}
                  changed={setDirty}
                  reset={() => {
                    setDirty(false);
                    setReset((v) => v + 1);
                  }}
                  saved={async () => {
                    setDirty(false);
                    setNotice(
                      'Email settings saved. Verify changed connections before enabling delivery.',
                    );
                    await query.refetch();
                  }}
                />
              </NotificationPanel>
              <NotificationPanel
                id="email-test"
                title="Send test email"
                description="Test the saved connection, then enter the code from the received email."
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
                      suffix: 'channel/test',
                      body: {
                        subject: String(fd.get('subject')),
                        message: String(fd.get('message')),
                      },
                    });
                  }}
                >
                  <div className="ntf-form-grid">
                    <label>
                      Recipient email
                      <input type="email" readOnly value={ownerIdentity()?.email ?? ''} />
                      <small>Your signed-in account receives the verification code.</small>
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
                  <div className="ntf-actions">
                    <button className="ntf-primary" disabled={!canTest}>
                      {action.isPending && action.variables?.suffix === 'channel/test'
                        ? 'Sending test…'
                        : 'Send test email'}
                      <Send size={15} aria-hidden="true" />
                    </button>
                    <small>Uses your saved provider settings.</small>
                  </div>
                </form>
                <div className="ntf-verification">
                  <div>
                    <h3>Confirm receipt</h3>
                    <p>
                      Enter the eight-digit code from the test email. After verification, enable
                      delivery in the connection form.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!canTest) return;
                      action.mutate({
                        suffix: 'channel/verify',
                        body: { code: String(new FormData(e.currentTarget).get('code')) },
                      });
                    }}
                  >
                    <label>
                      Connection test code
                      <input
                        className="ntf-code-input"
                        name="code"
                        required
                        inputMode="numeric"
                        pattern="[0-9]{8}"
                        maxLength={8}
                        autoComplete="one-time-code"
                        placeholder="00000000"
                      />
                    </label>
                    <button disabled={!canTest}>
                      {action.isPending && action.variables?.suffix === 'channel/verify'
                        ? 'Confirming…'
                        : 'Confirm connection test'}
                    </button>
                  </form>
                </div>
              </NotificationPanel>
              <NotificationPanel
                title="Delivery events"
                description="Track delivery, bounces and complaints using authenticated provider callbacks."
                icon={Webhook}
              >
                {row.provider === 'smtp' ? (
                  <>
                    <p className="ntf-helper">
                      Use a signed adapter for SMTP delivery events. Rotating its secret requires
                      updating your adapter.
                    </p>
                    <button
                      disabled={action.isPending || dirty || !row.host}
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
                  </>
                ) : (
                  <>
                    <NotificationStatus ready={row.nativeWebhookConfigured}>
                      {row.nativeWebhookConfigured
                        ? 'Provider event secret configured'
                        : 'Provider event secret not configured'}
                    </NotificationStatus>
                    <p className="ntf-helper">
                      Configure the provider’s event secret under the connection’s delivery event
                      options.
                    </p>
                    <label>
                      Saved provider webhook URL
                      <input
                        readOnly
                        value={row.nativeWebhookUrl ?? ''}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </label>
                  </>
                )}
                <a
                  className="ntf-text-link"
                  href="/reports/deliveries"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('reports/deliveries');
                  }}
                >
                  Open report delivery history
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </NotificationPanel>
            </div>
            <aside className="ntf-side-column">
              <NotificationPanel title="Connection checklist" icon={ShieldCheck}>
                <ul className="ntf-checklist">
                  <li>
                    <Check size={16} aria-hidden="true" />
                    <span>Verify your sender domain with the email provider.</span>
                  </li>
                  <li>
                    <Check size={16} aria-hidden="true" />
                    <span>Save credentials, send a test and confirm its code.</span>
                  </li>
                  <li>
                    <Check size={16} aria-hidden="true" />
                    <span>Enable email delivery and save the setting.</span>
                  </li>
                </ul>
                <p className="ntf-helper">
                  Changing your sender or connection requires a new verification.
                </p>
              </NotificationPanel>
              <NotificationPanel
                title="Report recipients"
                icon={Bell}
                description="Control who receives scheduled reports."
              >
                <a
                  className="ntf-text-link"
                  href="/reports/recipients"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('reports/recipients');
                  }}
                >
                  Manage recipients
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </NotificationPanel>
            </aside>
          </div>
        </>
      )}
      {secret && (
        <AdminDialog title="Email event secret · shown once" close={() => setSecret(null)}>
          <div className="ntf-workspace ntf-dialog-content">
            <p>Save this secret securely before closing.</p>
            <code>{secret.secret}</code>
            <p>{secret.url}</p>
            <p>{secret.signature}</p>
            <button onClick={() => setSecret(null)}>I have saved the secret</button>
          </div>
        </AdminDialog>
      )}
    </NotificationWorkspace>
  );
}
function EmailEditor({
  row,
  blocked,
  changed,
  reset,
  saved,
}: {
  row: ReportEmailView;
  blocked: boolean;
  changed: (dirty: boolean) => void;
  reset: () => void;
  saved: () => Promise<void>;
}) {
  const [provider, setProvider] = useState(row.provider ?? 'smtp'),
    [enabled, setEnabled] = useState(row.enabled),
    [connectionChanged, setConnectionChanged] = useState(false),
    [webhook, setWebhook] = useState(''),
    [showSecret, setShowSecret] = useState(false);
  const save = useMutation({
    mutationFn: (body: unknown) =>
      api(`${endpoint}/properties/${row.propertyId}/channel`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      draft.clear();
      await saved();
    },
  });
  const draft = useNotificationDraft(save.isPending, changed),
    busy = blocked || save.isPending;
  const labels = { smtp: 'SMTP', resend: 'Resend API', brevo: 'Brevo API' };
  const verified = Boolean(
    row.testedAt && row.testedRevision === row.revision && !connectionChanged,
  );
  const callback = (
    row.nativeWebhookUrl ??
    `${window.location.origin}${endpoint}/provider-events/${row.propertyId}/${provider}`
  ).replace(/\/(smtp|resend|brevo)$/, '/' + provider);
  return (
    <form
      onChangeCapture={(e) => {
        draft.mark();
        if (
          ['host', 'port', 'fromName', 'fromEmail', 'username', 'password', 'apiKey'].includes(
            (e.target as unknown as HTMLInputElement).name,
          )
        ) {
          setConnectionChanged(true);
          setEnabled(false);
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const fd = new FormData(e.currentTarget),
          password = String(fd.get('password') ?? ''),
          apiKey = String(fd.get('apiKey') ?? ''),
          port = Number(fd.get('port') ?? 587);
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
      <fieldset disabled={busy} className="ntf-form-section">
        <legend>Delivery provider</legend>
        <label>
          Email provider
          <select
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value as typeof provider);
              setConnectionChanged(true);
              setEnabled(false);
              setWebhook('');
              setShowSecret(false);
            }}
          >
            {Object.entries(labels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p className="ntf-helper">
          {provider === 'smtp'
            ? 'Use any transactional email service with a TLS SMTP relay. SMTP credentials may differ from API credentials.'
            : `Connect using your ${labels[provider]} API credentials. Saved keys stay with their own provider.`}
        </p>
        <div className="ntf-form-grid">
          <label>
            Sender name
            <input name="fromName" required maxLength={120} defaultValue={row.fromName} />
          </label>
          <label>
            Verified sender email
            <input
              name="fromEmail"
              type="email"
              required
              maxLength={254}
              defaultValue={row.fromEmail}
            />
          </label>
        </div>
      </fieldset>
      <fieldset disabled={busy} className="ntf-form-section">
        <legend>{labels[provider]} credentials</legend>
        {provider === 'smtp' ? (
          <div className="ntf-form-grid">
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
            <NotificationSecret
              label="SMTP password"
              name="password"
              required={!row.passwordConfigured}
              autoComplete="new-password"
              placeholder={
                row.passwordConfigured
                  ? 'Leave blank to keep saved password'
                  : 'Enter SMTP password'
              }
              hint="Saved passwords are encrypted and never displayed."
            />
          </div>
        ) : (
          <NotificationSecret
            key={provider}
            label={labels[provider] + ' key'}
            name="apiKey"
            autoComplete="new-password"
            required={!row.configuredApiProviders?.includes(provider)}
            placeholder={
              row.configuredApiProviders?.includes(provider)
                ? 'Leave blank to keep this provider’s saved API key'
                : 'Paste the provider API key'
            }
            hint="Leave blank to retain this provider’s saved key."
          />
        )}
      </fieldset>
      {provider !== 'smtp' && (
        <details className="ntf-disclosure">
          <summary>
            Delivery event options <span>Optional provider callbacks</span>
          </summary>
          <div>
            <p>
              {provider === 'resend'
                ? 'Create a Resend webhook for delivered, bounced, complained and failed events, then paste its signing secret here.'
                : 'Create a Brevo transactional webhook for delivery and failure events. Set Bearer token authentication to the same secret entered here.'}
            </p>
            <label>
              Provider webhook URL
              <input readOnly value={callback} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <NotificationSecret
              label={
                provider === 'resend'
                  ? 'Resend webhook signing secret'
                  : 'Brevo webhook Bearer token'
              }
              autoComplete="new-password"
              minLength={provider === 'brevo' ? 32 : 24}
              maxLength={512}
              value={webhook}
              onChange={(e) => setWebhook(e.target.value)}
              placeholder="Leave blank to retain a saved secret"
            />
            {provider === 'brevo' && (
              <div className="ntf-actions">
                <button
                  type="button"
                  onClick={() => {
                    const bytes = crypto.getRandomValues(new Uint8Array(32));
                    setWebhook(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
                    draft.mark();
                    setShowSecret(true);
                  }}
                >
                  Generate Bearer token
                </button>
                {showSecret && <code>{webhook}</code>}
              </div>
            )}
            <p className="ntf-helper">
              Secrets are encrypted. Previously used providers retain their own authenticated
              callback credentials.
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
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </details>
      )}
      <div className="ntf-activation">
        <div>
          <span className="ntf-kicker">Step 3 · Enable</span>
          <h3>Email delivery</h3>
          <p>
            {verified
              ? 'Your saved connection is verified and ready for delivery.'
              : 'Save the connection and confirm a test email before enabling delivery.'}
          </p>
        </div>
        <label className="ntf-check">
          <input
            name="enabled"
            type="checkbox"
            checked={enabled}
            disabled={busy || !verified}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Enable email notifications
        </label>
      </div>
      <NotificationSaveBar
        dirty={draft.dirty}
        busy={busy}
        label="Save email provider"
        reset={() => {
          draft.clear();
          reset();
        }}
      />
    </form>
  );
}
