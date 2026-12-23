import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  SlidersHorizontal,
  History,
  Eye,
  Pencil,
  RefreshCw,
  ArrowUpRight,
  ShieldCheck,
  Search,
  Plus,
  RotateCcw,
  Send,
} from 'lucide-react';
import {
  NOTIFICATION_EVENTS,
  type NotificationTemplateView,
  type NotificationRuleView,
  type NotificationHistoryView,
  type NotificationHistoryItem,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { AdminDialog } from './dialog.js';
import type { OwnerSection } from './navigation-data.js';
import {
  NotificationWorkspace,
  NotificationPanel,
  NotificationStatus,
  NotificationNotice,
  NotificationError,
  NotificationLoading,
  NotificationEmpty,
  notificationDate,
} from './notification-layout.js';
type Props = { propertyId: string; navigate: (s: OwnerSection) => void };
type Recipient = { id: string; user: { name: string; email: string }; outletIds: string[] };
const path = (id: string) => `/api/v1/admin/properties/${id}/notifications`;
const eventName = (id: string) =>
  NOTIFICATION_EVENTS.find((e) => e.id === id)?.name ??
  (id === 'system.sms_verification'
    ? 'SMS verification'
    : id === 'staff.invitation'
      ? 'Staff invitation'
      : id === 'staff.password_reset'
        ? 'Staff password reset'
        : ((
            {
              'staff.badge_pin': 'Staff badge PIN setup',
              'staff.welcome': 'Staff welcome',
              'staff.badge_issued': 'Staff badge issued',
              'system.email_verification': 'Email verification',
            } as Record<string, string>
          )[id] ?? id));
const channelName = (id: string) => ({ email: 'Email', sms: 'SMS', push: 'Push' })[id] ?? id;
const statusName = (id: string) =>
  ({
    queued: 'Queued',
    sending: 'Sending',
    accepted: 'Accepted by provider',
    delivered: 'Delivery confirmed',
    failed: 'Failed',
    unknown: 'Outcome unknown',
    skipped: 'Skipped',
    cancelled: 'Cancelled',
    bounced: 'Bounced',
    complained: 'Complaint',
  })[id] ?? id;
export function NotificationTemplatesPage({ propertyId, navigate }: Props) {
  const query = useQuery({
    queryKey: ['notification-templates', propertyId],
    queryFn: ({ signal }) =>
      ownerApi<NotificationTemplateView[]>(path(propertyId) + '/templates', { signal }),
    retry: 1,
  });
  const [locale, setLocale] = useState('en'),
    [channel, setChannel] = useState('all'),
    [search, setSearch] = useState(''),
    [edit, setEdit] = useState<NotificationTemplateView | null>(null),
    [notice, setNotice] = useState('');
  const rows = (query.data ?? []).filter(
    (row) =>
      row.locale === locale &&
      (channel === 'all' || row.channel === channel) &&
      eventName(row.event).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <NotificationWorkspace
      page="notifications/templates"
      navigate={navigate}
      actions={
        <button disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw size={16} aria-hidden="true" />
          Refresh templates
        </button>
      }
    >
      {notice && <NotificationNotice>{notice}</NotificationNotice>}
      <NotificationError error={query.error} />
      <NotificationPanel
        title="Message templates"
        description="Publish channel-specific messages with safe, predefined variables. Changes apply to future notifications; queued messages retain their published version."
        icon={FileText}
      >
        <div className="ntf-toolbar">
          <label className="ntf-search">
            <span>Search templates</span>
            <span className="ntf-search-input">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find an event"
              />
            </span>
          </label>
          <label>
            Template channel
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="all">All channels</option>
              {['email', 'sms', 'push'].map((c) => (
                <option key={c} value={c}>
                  {channelName(c)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Template language
            <select value={locale} onChange={(e) => setLocale(e.target.value)}>
              <option value="en">English</option>
              <option value="pcm">Nigerian Pidgin</option>
              <option value="fr">French</option>
            </select>
          </label>
        </div>
        {query.isPending ? (
          <NotificationLoading />
        ) : query.isError && !query.data ? (
          <button onClick={() => void query.refetch()}>Retry templates</button>
        ) : rows.length ? (
          <div className="ntf-template-grid">
            {rows.map((row) => (
              <article key={row.event + row.channel}>
                <div className="ntf-card-top">
                  <span className="ntf-template-channel">{channelName(row.channel)}</span>
                  <NotificationStatus ready={row.custom}>
                    {row.custom ? 'Custom · v' + row.revision : 'System default'}
                  </NotificationStatus>
                </div>
                <h3>{eventName(row.event)}</h3>
                <p className="ntf-template-excerpt">{row.subject || row.body}</p>
                <small>
                  {row.locale.toUpperCase()} ·{' '}
                  {row.updatedAt
                    ? 'Updated ' + notificationDate(row.updatedAt)
                    : 'Ready to customize'}
                </small>
                <button onClick={() => setEdit(row)}>
                  <Pencil size={15} aria-hidden="true" />
                  Edit template
                  <span className="ntf-sr-only">
                    {' '}
                    · {eventName(row.event)} · {channelName(row.channel)}
                  </span>
                </button>
              </article>
            ))}
          </div>
        ) : (
          <NotificationEmpty
            title="No matching templates"
            description="Choose another channel or search for a different event."
          />
        )}
      </NotificationPanel>
      <p className="ntf-notice">
        <ShieldCheck size={18} aria-hidden="true" />
        <span>
          Security verification codes use protected messages. Templates and event rules cannot
          disable or change those codes. Preview data is fictional and never sends a message.
        </span>
      </p>
      {edit && (
        <TemplateEditor
          row={edit}
          url={path(propertyId)}
          close={() => setEdit(null)}
          saved={async () => {
            setEdit(null);
            setNotice('Template published. Future notifications use the new version.');
            await query.refetch();
          }}
        />
      )}
    </NotificationWorkspace>
  );
}
function TemplateEditor({
  row,
  url,
  close,
  saved,
}: {
  row: NotificationTemplateView;
  url: string;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const [subject, setSubject] = useState(row.subject),
    [body, setBody] = useState(row.body);
  const definition = NOTIFICATION_EVENTS.find((e) => e.id === row.event)!;
  const input = { event: row.event, channel: row.channel, locale: row.locale, subject, body };
  const preview = useMutation({
    mutationFn: () =>
      ownerApi<{ subject: string; body: string }>(url + '/templates/preview', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  });
  const save = useMutation({
    mutationFn: (reset: boolean) =>
      ownerApi(url + '/templates' + (reset ? '/reset' : ''), {
        method: reset ? 'POST' : 'PUT',
        body: JSON.stringify(
          reset
            ? {
                event: row.event,
                channel: row.channel,
                locale: row.locale,
                subject: row.subject,
                body: row.body,
                revision: row.revision,
              }
            : { ...input, revision: row.revision },
        ),
      }),
    onSuccess: saved,
  });
  return (
    <AdminDialog
      title={`Edit ${channelName(row.channel)} template · ${eventName(row.event)}`}
      close={close}
      busy={save.isPending || preview.isPending}
      drawer
    >
      <div className="ntf-workspace ntf-dialog-content">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!save.isPending) save.mutate(false);
          }}
        >
          <NotificationError error={save.error} />
          <NotificationError error={preview.error} />
          <p className="ntf-helper">
            {row.locale.toUpperCase()} ·{' '}
            {row.custom ? 'Published version ' + row.revision : 'System default'}. Email order
            alerts go to verified staff; SMS and push go to the guest.
          </p>
          {row.channel !== 'sms' && (
            <label>
              {row.channel === 'push' ? 'Push title' : 'Email subject'}
              <input
                required
                value={subject}
                maxLength={row.channel === 'push' ? 100 : 150}
                onChange={(e) => {
                  setSubject(e.target.value);
                  preview.reset();
                }}
              />
            </label>
          )}
          <label>
            Message body
            <textarea
              required
              value={body}
              maxLength={row.channel === 'sms' ? 480 : row.channel === 'push' ? 240 : 3000}
              rows={8}
              onChange={(e) => {
                setBody(e.target.value);
                preview.reset();
              }}
            />
            <small>{body.length} characters · Plain text; HTML is not executed.</small>
          </label>
          <fieldset>
            <legend>Available variables</legend>
            <p className="ntf-helper">Select a variable to append it to the message.</p>
            <div className="ntf-variable-list">
              {definition.variables.map((variable) => (
                <button
                  key={variable}
                  type="button"
                  onClick={() => {
                    setBody((v) => v + ' {{' + variable + '}}');
                    preview.reset();
                  }}
                >
                  <Plus size={13} aria-hidden="true" />
                  {'{{' + variable + '}}'}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="ntf-actions">
            <button
              type="button"
              disabled={preview.isPending || save.isPending}
              onClick={() => preview.mutate()}
            >
              <Eye size={16} aria-hidden="true" />
              {preview.isPending ? 'Preparing preview…' : 'Preview with sample data'}
            </button>
            {row.custom && (
              <button
                type="button"
                disabled={save.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      'Restore the system default for this template? Future notifications will use the default.',
                    )
                  )
                    save.mutate(true);
                }}
              >
                <RotateCcw size={15} aria-hidden="true" />
                Restore default
              </button>
            )}
          </div>
          {preview.data && (
            <section className="ntf-preview-message" aria-label="Template preview">
              <span className="ntf-kicker">Sample preview · No message sent</span>
              {preview.data.subject && <h3>{preview.data.subject}</h3>}
              <pre>{preview.data.body}</pre>
            </section>
          )}
          <div className="ntf-drawer-footer">
            <button type="button" disabled={save.isPending} onClick={close}>
              Cancel
            </button>
            <button className="ntf-primary" disabled={save.isPending}>
              {save.isPending ? 'Publishing…' : 'Publish template'}
            </button>
          </div>
        </form>
      </div>
    </AdminDialog>
  );
}
export function NotificationRulesPage({ propertyId, navigate }: Props) {
  const query = useQuery({
    queryKey: ['notification-rules', propertyId],
    queryFn: ({ signal }) =>
      ownerApi<NotificationRuleView[]>(path(propertyId) + '/rules', { signal }),
    retry: 1,
  });
  const catalogue = useQuery({
    queryKey: ['notification-catalogue', propertyId],
    queryFn: ({ signal }) =>
      ownerApi<{ recipients: Recipient[] }>(path(propertyId) + '/catalogue', { signal }),
    retry: 1,
  });
  const [edit, setEdit] = useState<NotificationRuleView | null>(null),
    [notice, setNotice] = useState('');
  return (
    <NotificationWorkspace page="notifications/rules" navigate={navigate}>
      {notice && <NotificationNotice>{notice}</NotificationNotice>}
      <NotificationError error={query.error} />
      <NotificationError error={catalogue.error} />
      <NotificationPanel
        title="Event-to-channel rules"
        description="Choose which channels respond to each event. Guest consent, recipient permissions and verified provider connections always apply."
        icon={SlidersHorizontal}
      >
        {query.isPending ? (
          <NotificationLoading />
        ) : query.isError && !query.data ? (
          <button onClick={() => void query.refetch()}>Retry rules</button>
        ) : (
          <div className="ntf-rule-list">
            {query.data?.map((row) => (
              <article key={row.event}>
                <div>
                  <div className="ntf-card-top">
                    <h3>{eventName(row.event)}</h3>
                    <NotificationStatus ready={row.enabled}>
                      {row.enabled ? 'Enabled' : 'Paused'}
                    </NotificationStatus>
                  </div>
                  <p>{NOTIFICATION_EVENTS.find((e) => e.id === row.event)?.description}</p>
                  <div className="ntf-route-chips">
                    {row.channels.length ? (
                      row.channels.map((c) => (
                        <span key={c}>
                          {channelName(c)} →{' '}
                          {c === 'email'
                            ? row.event === 'report.ready'
                              ? 'Report recipients'
                              : 'Selected staff'
                            : 'Consenting guest'}
                        </span>
                      ))
                    ) : (
                      <span>No channels selected</span>
                    )}
                  </div>
                  <small>
                    {row.custom ? 'Custom rule · v' + row.revision : 'System default'}
                    {row.event !== 'report.ready' && row.channels.includes('email')
                      ? ' · ' + row.emailRecipientIds.length + ' staff recipients'
                      : ''}
                  </small>
                </div>
                <button
                  onClick={() => setEdit(row)}
                  disabled={catalogue.isPending || catalogue.isError}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Edit rule<span className="ntf-sr-only"> · {eventName(row.event)}</span>
                </button>
              </article>
            ))}
          </div>
        )}
      </NotificationPanel>
      <NotificationPanel title="Recipients and consent" icon={ShieldCheck}>
        <p className="ntf-helper">
          Operational email alerts use selected staff whose report email address is verified and who
          have operations access for the outlet. Report-ready emails retain their schedule and
          report-recipient scope. SMS requires current guest consent; push requires an active
          browser subscription.
        </p>
        <a
          className="ntf-text-link"
          href="/reports/recipients"
          onClick={(e) => {
            e.preventDefault();
            navigate('reports/recipients');
          }}
        >
          Manage verified staff recipients
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </NotificationPanel>
      {edit && (
        <RuleEditor
          row={edit}
          recipients={catalogue.data?.recipients ?? []}
          url={path(propertyId)}
          close={() => setEdit(null)}
          saved={async () => {
            setEdit(null);
            setNotice(
              'Event rule saved. Pending deliveries recheck the current rule before sending.',
            );
            await query.refetch();
          }}
        />
      )}
    </NotificationWorkspace>
  );
}
function RuleEditor({
  row,
  recipients,
  url,
  close,
  saved,
}: {
  row: NotificationRuleView;
  recipients: Recipient[];
  url: string;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(row.enabled),
    [channels, setChannels] = useState(row.channels),
    [ids, setIds] = useState(row.emailRecipientIds);
  const event = NOTIFICATION_EVENTS.find((e) => e.id === row.event)!;
  const save = useMutation({
    mutationFn: () =>
      ownerApi(url + '/rules', {
        method: 'PUT',
        body: JSON.stringify({
          event: row.event,
          enabled,
          channels,
          emailRecipientIds: ids,
          revision: row.revision,
        }),
      }),
    onSuccess: saved,
  });
  return (
    <AdminDialog title={'Event rule · ' + event.name} close={close} busy={save.isPending} drawer>
      <div className="ntf-workspace ntf-dialog-content">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!save.isPending) save.mutate();
          }}
        >
          <NotificationError error={save.error} />
          <p>{event.description}</p>
          <label className="ntf-check">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            Enable notifications for this event
          </label>
          <fieldset>
            <legend>Delivery channels</legend>
            {event.channels.map((channel) => (
              <label className="ntf-event" key={channel}>
                <input
                  type="checkbox"
                  checked={channels.includes(channel)}
                  onChange={(e) =>
                    setChannels(
                      e.target.checked
                        ? [...channels, channel]
                        : channels.filter((c) => c !== channel),
                    )
                  }
                />
                <span>
                  <strong>{channelName(channel)}</strong>
                  <small>
                    {channel === 'email'
                      ? row.event === 'report.ready'
                        ? 'Authorized report recipients'
                        : 'Selected verified staff recipients'
                      : channel === 'sms'
                        ? 'Guest phone with active SMS consent'
                        : 'Guest browser with push permission'}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          {channels.includes('email') && row.event !== 'report.ready' && (
            <fieldset>
              <legend>Staff email recipients</legend>
              {recipients.length ? (
                recipients.map((recipient) => (
                  <label className="ntf-event" key={recipient.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(recipient.id)}
                      onChange={(e) =>
                        setIds(
                          e.target.checked
                            ? [...ids, recipient.id]
                            : ids.filter((id) => id !== recipient.id),
                        )
                      }
                    />
                    <span>
                      <strong>{recipient.user.name}</strong>
                      <small>{recipient.user.email}</small>
                    </span>
                  </label>
                ))
              ) : (
                <p>
                  No verified operations recipients are available. Configure and verify them in
                  Reports → Report Recipients first.
                </p>
              )}
            </fieldset>
          )}
          <p className="ntf-helper">
            Disabling a rule stops pending sends. Enabling it does not replay old events. Each
            future message uses the template published when its delivery is prepared.
          </p>
          <div className="ntf-drawer-footer">
            <button type="button" disabled={save.isPending} onClick={close}>
              Cancel
            </button>
            <button
              className="ntf-primary"
              disabled={
                save.isPending ||
                (enabled && !channels.length) ||
                (enabled &&
                  channels.includes('email') &&
                  row.event !== 'report.ready' &&
                  !ids.length)
              }
            >
              {save.isPending ? 'Saving…' : 'Save event rule'}
            </button>
          </div>
        </form>
      </div>
    </AdminDialog>
  );
}
export function NotificationHistoryPage({ propertyId, navigate }: Props) {
  const client = useQueryClient(),
    [channel, setChannel] = useState(''),
    [status, setStatus] = useState(''),
    [event, setEvent] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [cursors, setCursors] = useState<Array<string | undefined>>([undefined]),
    [selected, setSelected] = useState<NotificationHistoryItem | null>(null),
    [retry, setRetry] = useState<NotificationHistoryItem | null>(null),
    [ack, setAck] = useState(false),
    [notice, setNotice] = useState('');
  const cursor = cursors[cursors.length - 1],
    params = new URLSearchParams({ limit: '25' });
  if (channel) params.set('channel', channel);
  if (status) params.set('status', status);
  if (event) params.set('event', event);
  if (from) params.set('from', from + 'T00:00:00.000Z');
  if (to) params.set('to', to + 'T23:59:59.999Z');
  if (cursor) params.set('cursor', cursor);
  const query = useQuery({
    queryKey: ['notification-history', propertyId, params.toString()],
    queryFn: ({ signal }) =>
      ownerApi<NotificationHistoryView>(path(propertyId) + '/history?' + params, { signal }),
    retry: 1,
    refetchInterval: 15000,
    refetchOnWindowFocus: false,
  });
  const detail = useQuery({
    queryKey: ['notification-delivery', propertyId, selected?.id],
    enabled: Boolean(selected),
    queryFn: ({ signal }) =>
      ownerApi<{
        delivery: {
          status: string;
          provider?: string;
          templateRevision?: number;
          notificationTemplateRevision?: number;
        };
        attempts: Array<{
          id: string;
          number: number;
          status: string;
          createdAt: string;
          error?: string;
        }>;
        payload: { subject: string; body: string } | null;
      }>(path(propertyId) + '/history/' + encodeURIComponent(selected!.id), { signal }),
    retry: 1,
  });
  const action = useMutation({
    mutationFn: (row: NotificationHistoryItem) =>
      ownerApi(path(propertyId) + '/history/' + encodeURIComponent(row.id) + '/retry', {
        method: 'POST',
        body: JSON.stringify({ acknowledgeDuplicateRisk: ack }),
      }),
    onSuccess: async () => {
      setRetry(null);
      setNotice(
        'Retry queued. Consent, permissions, event rules and channel availability will be checked again.',
      );
      await client.invalidateQueries({ queryKey: ['notification-history', propertyId] });
      await client.invalidateQueries({ queryKey: ['notification-delivery', propertyId] });
    },
  });
  const change = (setter: (v: string) => void, value: string) => {
    setter(value);
    setCursors([undefined]);
  };
  return (
    <NotificationWorkspace
      page="notifications/history"
      navigate={navigate}
      actions={
        <button disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw size={16} aria-hidden="true" />
          Refresh history
        </button>
      }
    >
      {notice && <NotificationNotice>{notice}</NotificationNotice>}
      <NotificationError error={query.error} />
      <NotificationPanel
        title="Unified delivery history"
        icon={History}
        description="Email, SMS and push in one view, including report emails and protected verification sends. Recipient details are masked."
      >
        <div className="ntf-history-filters">
          <label>
            Delivery channel
            <select value={channel} onChange={(e) => change(setChannel, e.target.value)}>
              <option value="">All channels</option>
              {['email', 'sms', 'push'].map((c) => (
                <option key={c} value={c}>
                  {channelName(c)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Delivery status
            <select value={status} onChange={(e) => change(setStatus, e.target.value)}>
              <option value="">All statuses</option>
              {[
                'queued',
                'sending',
                'accepted',
                'delivered',
                'failed',
                'unknown',
                'skipped',
                'cancelled',
                'bounced',
                'complained',
              ].map((s) => (
                <option key={s} value={s}>
                  {statusName(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Notification event
            <select value={event} onChange={(e) => change(setEvent, e.target.value)}>
              <option value="">All events</option>
              {[
                ...NOTIFICATION_EVENTS.map((e) => e.id),
                'system.email_verification',
                'system.sms_verification',
                'staff.invitation',
                'staff.password_reset',
                'staff.badge_pin',
                'staff.welcome',
                'staff.badge_issued',
              ].map((e) => (
                <option key={e} value={e}>
                  {eventName(e)}
                </option>
              ))}
            </select>
          </label>
          <label>
            From date · UTC
            <input type="date" value={from} onChange={(e) => change(setFrom, e.target.value)} />
          </label>
          <label>
            To date · UTC
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => change(setTo, e.target.value)}
            />
          </label>
        </div>
        {query.isPending ? (
          <NotificationLoading label="Loading delivery history…" />
        ) : query.isError && !query.data ? (
          <button onClick={() => void query.refetch()}>Retry delivery history</button>
        ) : query.data?.items.length ? (
          <div className="ntf-history-list">
            {query.data.items.map((row) => (
              <article key={row.id}>
                <div className="ntf-history-heading">
                  <span className="ntf-template-channel">{channelName(row.channel)}</span>
                  <strong>{eventName(row.event)}</strong>
                  <NotificationStatus ready={row.status === 'delivered'}>
                    {statusName(row.status)}
                  </NotificationStatus>
                </div>
                <div className="ntf-history-meta">
                  <span>{row.recipient}</span>
                  <span>{row.provider ?? 'Provider not selected'}</span>
                  <span>
                    {row.attempts} attempt{row.attempts === 1 ? '' : 's'}
                  </span>
                  <time>{notificationDate(row.createdAt)}</time>
                </div>
                {row.lastError && <p className="ntf-delivery-error">{row.lastError}</p>}
                <div className="ntf-actions">
                  <button onClick={() => setSelected(row)}>
                    <Eye size={15} aria-hidden="true" />
                    View delivery
                  </button>
                  {row.canRetry && (
                    <button
                      onClick={() => {
                        setAck(false);
                        action.reset();
                        setRetry(row);
                      }}
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      Review retry
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <NotificationEmpty
            title="No deliveries match"
            description="New notifications appear here after an event occurs. Adjust your date, channel or status filters to review earlier activity."
          />
        )}
        <div className="ntf-history-pagination">
          <small>Page {cursors.length} · Up to 25 deliveries · Refreshes every 15 seconds</small>
          <div className="ntf-actions">
            <button
              disabled={cursors.length === 1 || query.isFetching}
              onClick={() => setCursors((v) => v.slice(0, -1))}
            >
              Previous
            </button>
            <button
              disabled={!query.data?.nextCursor || query.isFetching}
              onClick={() => setCursors((v) => [...v, query.data!.nextCursor!])}
            >
              Next
            </button>
          </div>
        </div>
      </NotificationPanel>
      <p className="ntf-notice">
        <ShieldCheck size={18} aria-hidden="true" />
        <span>
          “Accepted by provider” confirms queue acceptance, not inbox or handset delivery. Push
          services do not confirm on-screen display. Encrypted message content is kept for seven
          days, history for 90 days; report records follow report retention. Verification codes are
          never stored in this history.
        </span>
      </p>
      {selected && (
        <AdminDialog
          title={'Delivery · ' + eventName(selected.event)}
          close={() => setSelected(null)}
          drawer
        >
          <div className="ntf-workspace ntf-dialog-content">
            <NotificationError error={detail.error} />
            {detail.isPending ? (
              <NotificationLoading />
            ) : (
              detail.data && (
                <>
                  <NotificationStatus ready={detail.data.delivery.status === 'delivered'}>
                    {statusName(detail.data.delivery.status)}
                  </NotificationStatus>
                  <dl className="ntf-delivery-details">
                    <div>
                      <dt>Channel</dt>
                      <dd>{channelName(selected.channel)}</dd>
                    </div>
                    <div>
                      <dt>Recipient</dt>
                      <dd>{selected.recipient}</dd>
                    </div>
                    <div>
                      <dt>Provider</dt>
                      <dd>{detail.data.delivery.provider ?? 'Not selected'}</dd>
                    </div>
                    <div>
                      <dt>Template version</dt>
                      <dd>
                        {detail.data.delivery.templateRevision ??
                          detail.data.delivery.notificationTemplateRevision ??
                          'Not recorded'}
                      </dd>
                    </div>
                  </dl>
                  {detail.data.payload ? (
                    <section className="ntf-preview-message">
                      <span className="ntf-kicker">Message snapshot</span>
                      <h3>{detail.data.payload.subject}</h3>
                      <pre>{detail.data.payload.body}</pre>
                    </section>
                  ) : (
                    <p className="ntf-helper">
                      Message content is not retained for verification codes, or its retention
                      period has ended. Older report messages may have no content snapshot.
                    </p>
                  )}
                  <h3>Delivery attempts</h3>
                  {detail.data.attempts.length ? (
                    <ol className="ntf-attempt-list">
                      {detail.data.attempts.map((a) => (
                        <li key={a.id}>
                          <strong>
                            Attempt {a.number} · {statusName(a.status)}
                          </strong>
                          <small>{notificationDate(a.createdAt)}</small>
                          {a.error && <p>{a.error}</p>}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="ntf-helper">
                      {selected.source === 'report'
                        ? 'Report delivery records show the total attempts above; detailed history begins with the shared notification engine.'
                        : 'This message has not reached a transport attempt.'}
                    </p>
                  )}
                </>
              )
            )}
          </div>
        </AdminDialog>
      )}
      {retry && (
        <AdminDialog
          title="Review notification retry"
          close={() => setRetry(null)}
          busy={action.isPending}
        >
          <div className="ntf-workspace ntf-dialog-content">
            <NotificationError error={action.error} />
            <p>
              {channelName(retry.channel)} · {eventName(retry.event)} · {retry.recipient}
            </p>
            <p>
              A retry uses the retained message version when available. Older report emails are
              rendered from the current template. Expired order messages and verification codes
              cannot be retried here.
            </p>
            {retry.status === 'unknown' && (
              <label className="ntf-check">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I
                understand that this message may already have arrived and a retry could create a
                duplicate.
              </label>
            )}
            <button
              className="ntf-primary"
              disabled={action.isPending || (retry.status === 'unknown' && !ack)}
              onClick={() => action.mutate(retry)}
            >
              <Send size={16} aria-hidden="true" />
              {action.isPending ? 'Queueing…' : 'Queue retry'}
            </button>
          </div>
        </AdminDialog>
      )}
    </NotificationWorkspace>
  );
}
