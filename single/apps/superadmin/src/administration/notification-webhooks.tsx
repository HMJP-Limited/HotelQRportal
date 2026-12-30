import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PublicWebhookEventSchema, type PublicWebhookEvent } from '@hotelqr/contracts';
import {
  Plus,
  Search,
  Webhook,
  ShieldCheck,
  ExternalLink,
  Pencil,
  History,
  RefreshCw,
  Copy,
  Check,
  Trash2,
} from 'lucide-react';
import { ownerApi as api } from '../api.js';
import { AdminDialog } from './dialog.js';
import { useSettingsGuard } from './settings-studio.js';
import type { OwnerSection } from './navigation-data.js';
import {
  NotificationWorkspace,
  NotificationPanel,
  NotificationStatus,
  NotificationNotice,
  NotificationLoading,
  NotificationEmpty,
  NotificationError,
  notificationDate,
} from './notification-layout.js';
interface Subscription {
  id: string;
  name: string;
  url: string;
  events: PublicWebhookEvent[];
  status: string;
  updatedAt: string;
}
interface Delivery {
  id: string;
  status: string;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: string;
  event: { type: string };
}
const eventNames: Record<string, string> = {
  'order.placed': 'Order placed',
  'order.status_changed': 'Order status changed',
  'payment.captured': 'Payment captured',
  'order.delivered': 'Order delivered',
  'payment.refunded': 'Payment refunded',
  'pms.posted': 'Room charge posted',
  'pms.failed': 'Room charge failed',
};
const eventLabel = (event: string) =>
  eventNames[event] ?? event.split('.').join(' ').replaceAll('_', ' ');
const statusLabel = (status: string) =>
  ({
    pending: 'Pending',
    delivered: 'Delivered',
    dead_letter: 'Needs review',
    cancelled: 'Cancelled',
  })[status] ?? status.replaceAll('_', ' ');
export function WebhookSettingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const url = `/api/v1/admin/properties/${propertyId}/webhooks`;
  const query = useQuery({
    queryKey: ['notification-webhooks', propertyId],
    retry: 1,
    queryFn: ({ signal }) => api<Subscription[]>(url, { signal }),
  });
  const [edit, setEdit] = useState<Subscription | null | undefined>(undefined),
    [logs, setLogs] = useState<Subscription | null>(null),
    [secret, setSecret] = useState<string | null>(null),
    [notice, setNotice] = useState(''),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all');
  const action = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) =>
      api<{ secret?: string }>(url + path, {
        method,
        body: body ? JSON.stringify(body) : undefined,
      }),
    onSuccess: async (data) => {
      if (data?.secret) setSecret(data.secret);
      setNotice('Webhook settings updated.');
      await query.refetch();
    },
  });
  useSettingsGuard(false, action.isPending);
  const rows = query.data ?? [],
    filtered = rows.filter(
      (row) =>
        (filter === 'all' || row.status === filter) &&
        `${row.name} ${row.url} ${row.events.join(' ')}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  return (
    <NotificationWorkspace
      page="notifications/webhooks"
      navigate={navigate}
      actions={
        <button className="ntf-primary" disabled={action.isPending} onClick={() => setEdit(null)}>
          <Plus size={17} aria-hidden="true" />
          Add webhook endpoint
        </button>
      }
      summary={[
        ['Endpoints', query.isPending ? '…' : String(rows.length)],
        [
          'Active connections',
          query.isPending ? '…' : String(rows.filter((r) => r.status === 'active').length),
        ],
        ['Event types', String(PublicWebhookEventSchema.options.length)],
        ['Request signing', 'HMAC-SHA256'],
      ]}
    >
      <NotificationError error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading webhooks</button>
      )}
      <NotificationError error={action.error} />
      {notice && <NotificationNotice>{notice}</NotificationNotice>}
      {query.isSuccess && (
        <details>
          <summary>Event routing and integration reference</summary>
          <p>
            Check the active destinations for each event before adding another endpoint. Paused
            subscriptions are excluded.
          </p>
          <button
            type="button"
            onClick={() => {
              const routes = PublicWebhookEventSchema.options.map((event) => ({
                event,
                label: eventLabel(event),
                activeDestinations: rows
                  .filter((r) => r.status === 'active' && r.events.includes(event))
                  .map((r) => r.name),
              }));
              const a = document.createElement('a');
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(routes, null, 2)], { type: 'application/json' }),
              );
              a.download = 'LadyLynx-event-routes.json';
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            }}
          >
            Download routing reference
          </button>
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Active destinations</th>
              </tr>
            </thead>
            <tbody>
              {PublicWebhookEventSchema.options.map((event) => (
                <tr key={event}>
                  <td>{event}</td>
                  <td>
                    {rows
                      .filter((r) => r.status === 'active' && r.events.includes(event))
                      .map((r) => r.name)
                      .join(', ') || 'Unrouted'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <NotificationPanel
        title="Outbound webhooks"
        description="Choose events independently for each signed HTTPS destination, including payroll, transfers and ledger entries."
        icon={Webhook}
        aside={
          <button
            className="ntf-icon-button"
            aria-label="Refresh endpoints"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={17} />
          </button>
        }
      >
        <div className="ntf-toolbar">
          <label className="ntf-search">
            <span>Search endpoints</span>
            <span className="ntf-search-input">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, URL or event"
              />
            </span>
          </label>
          <label>
            Endpoint status
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All endpoints</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
          <span className="ntf-result-count" aria-live="polite">
            {filtered.length} of {rows.length} endpoints
          </span>
        </div>
        {query.isPending ? (
          <NotificationLoading label="Loading webhook endpoints…" />
        ) : query.isError && !query.data ? (
          <p className="ntf-helper">
            Endpoint data is unavailable. Retry loading to review your connections.
          </p>
        ) : filtered.length ? (
          <div
            className="ntf-table-wrap ntf-responsive-table"
            role="region"
            aria-label="Webhook endpoints"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Endpoint</th>
                  <th scope="col">Subscriptions</th>
                  <th scope="col">Status</th>
                  <th scope="col">Manage</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Endpoint">
                      <strong className="ntf-endpoint-name">{row.name}</strong>
                      <small className="ntf-endpoint-url">{row.url}</small>
                      <small>Updated {notificationDate(row.updatedAt)}</small>
                    </td>
                    <td data-label="Subscriptions">
                      <span className="ntf-event-count">
                        {row.events.length} event{row.events.length === 1 ? '' : 's'}
                      </span>
                      <small>
                        {row.events.slice(0, 2).map(eventLabel).join(' · ')}
                        {row.events.length > 2 ? ` +${row.events.length - 2}` : ''}
                      </small>
                    </td>
                    <td data-label="Status">
                      <NotificationStatus ready={row.status === 'active'}>
                        {row.status === 'active' ? 'Active' : 'Disabled'}
                      </NotificationStatus>
                    </td>
                    <td data-label="Manage">
                      <div className="ntf-row-actions">
                        <button disabled={action.isPending} onClick={() => setEdit(row)}>
                          <Pencil size={14} aria-hidden="true" />
                          Edit
                        </button>
                        <button disabled={action.isPending} onClick={() => setLogs(row)}>
                          <History size={14} aria-hidden="true" />
                          Delivery logs
                        </button>
                      </div>
                      <details className="ntf-row-more">
                        <summary>More actions</summary>
                        <div>
                          <button
                            disabled={action.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  'Rotate this endpoint signing secret? Update your receiving application immediately.',
                                )
                              )
                                action.mutate({ path: `/${row.id}/rotate-secret`, method: 'POST' });
                            }}
                          >
                            Rotate secret
                          </button>
                          <button
                            className="ntf-danger"
                            disabled={action.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  'Delete this endpoint and its delivery history? This cannot be undone.',
                                )
                              )
                                action.mutate({ path: `/${row.id}`, method: 'DELETE' });
                            }}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            Delete
                          </button>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <NotificationEmpty
            title={rows.length ? 'No matching endpoints' : 'Connect your first endpoint'}
            description={
              rows.length
                ? 'Try another search or status filter.'
                : 'Add an HTTPS endpoint and choose the events your integration needs. Install its signing secret before enabling delivery.'
            }
            action={
              rows.length ? (
                <button
                  onClick={() => {
                    setSearch('');
                    setFilter('all');
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <button onClick={() => setEdit(null)}>
                  <Plus size={16} aria-hidden="true" />
                  Create endpoint
                </button>
              )
            }
          />
        )}
      </NotificationPanel>
      <div className="ntf-two-column">
        <NotificationPanel
          title="Verify every delivery"
          description="Authenticate requests before processing an event."
          icon={ShieldCheck}
        >
          <p className="ntf-helper">
            Verify the webhook-id, webhook-timestamp and webhook-signature headers using your
            endpoint secret and the exact request body.
          </p>
          <code className="ntf-code-block">
            HMAC-SHA256(secret, eventId + "." + timestamp + "." + rawBody)
          </code>
          <p className="ntf-helper">
            Signatures use base64url with the v1= prefix. Reject stale timestamps and deduplicate by
            event ID.
          </p>
        </NotificationPanel>
        <NotificationPanel
          title="Recover failed deliveries"
          description="Review delivery history before replaying an event."
          icon={History}
        >
          <p className="ntf-helper">
            Deliveries retry with backoff. Open an endpoint’s delivery logs to inspect attempts and
            response codes. Dead-letter events can be replayed when the endpoint is active.
          </p>
          <p className="ntf-helper">
            A replay keeps the original event ID so your receiving system can prevent duplicate
            processing.
          </p>
        </NotificationPanel>
      </div>
      {edit !== undefined && (
        <WebhookEditor
          row={edit}
          url={url}
          close={() => setEdit(undefined)}
          saved={(data) => {
            setEdit(undefined);
            if (data?.secret) setSecret(data.secret);
            setNotice('Webhook endpoint saved.');
            void query.refetch();
          }}
        />
      )}
      {logs && <WebhookLogs row={logs} url={url} close={() => setLogs(null)} />}
      {secret && <SecretDialog secret={secret} close={() => setSecret(null)} />}
    </NotificationWorkspace>
  );
}
function SecretDialog({ secret, close }: { secret: string; close: () => void }) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  return (
    <AdminDialog title="Webhook signing secret · shown once" close={close}>
      <div className="ntf-workspace ntf-dialog-content">
        <span className="ntf-icon">
          <ShieldCheck size={24} aria-hidden="true" />
        </span>
        <p>Save this secret in your receiving application. It cannot be viewed again.</p>
        <code className="ntf-code-block">{secret}</code>
        {error && <p role="alert">{error}</p>}
        <div className="ntf-actions">
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(secret);
                setCopied(true);
              } catch {
                setError('Copy is unavailable. Select and copy the secret above.');
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}{' '}
            {copied ? 'Secret copied' : 'Copy secret'}
          </button>
          <button className="ntf-primary" onClick={close}>
            I have saved the secret
          </button>
        </div>
      </div>
    </AdminDialog>
  );
}
function WebhookEditor({
  row,
  url,
  close,
  saved,
}: {
  row: Subscription | null;
  url: string;
  close: () => void;
  saved: (data: { secret?: string }) => void;
}) {
  const [events, setEvents] = useState<PublicWebhookEvent[]>(row?.events ?? ['order.placed']),
    [status, setStatus] = useState(row?.status ?? 'disabled');
  const save = useMutation({
    mutationFn: (body: unknown) =>
      api<{ secret?: string }>(url + (row ? '/' + row.id : ''), {
        method: row ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: saved,
  });
  return (
    <AdminDialog
      title={row ? 'Edit webhook endpoint' : 'Add webhook endpoint'}
      close={close}
      busy={save.isPending}
      drawer
    >
      <div className="ntf-workspace ntf-dialog-content">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (save.isPending) return;
            const fd = new FormData(e.currentTarget);
            save.mutate({
              name: String(fd.get('name')),
              url: String(fd.get('url')),
              events,
              status,
            });
          }}
        >
          <NotificationError error={save.error} />
          <p className="ntf-helper">
            Each endpoint has its own URL, event subscriptions and signing secret.
          </p>
          <fieldset className="ntf-form-section" disabled={save.isPending}>
            <legend>Destination</legend>
            <label>
              Endpoint name
              <input
                name="name"
                required
                maxLength={100}
                placeholder="For example, hotel operations"
                defaultValue={row?.name ?? ''}
              />
            </label>
            <label>
              HTTPS URL
              <input
                name="url"
                type="url"
                required
                maxLength={2048}
                pattern="https://.*"
                placeholder="https://your-system.example/webhooks/hotelqr"
                defaultValue={row?.url ?? ''}
              />
            </label>
            <label>
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="disabled">Disabled</option>
                <option value="active">Active</option>
              </select>
            </label>
          </fieldset>
          <fieldset disabled={save.isPending}>
            <legend>Dispatch events · {events.length} selected</legend>
            <p className="ntf-helper">Choose only the events this integration needs.</p>
            <div className="ntf-event-list">
              {PublicWebhookEventSchema.options.map((event) => (
                <label className="ntf-event" key={event}>
                  <input
                    type="checkbox"
                    aria-label={event}
                    checked={events.includes(event)}
                    onChange={(e) =>
                      setEvents(
                        e.target.checked ? [...events, event] : events.filter((v) => v !== event),
                      )
                    }
                  />
                  <span>
                    <strong>{eventLabel(event)}</strong>
                    <small>{event}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {!row && (
            <p className="ntf-notice">
              <ShieldCheck size={18} aria-hidden="true" />
              <span>
                New endpoints default to disabled. Save the generated secret in your receiving
                system before activating delivery.
              </span>
            </p>
          )}
          <div className="ntf-drawer-footer">
            <button type="button" disabled={save.isPending} onClick={close}>
              Cancel
            </button>
            <button className="ntf-primary" disabled={save.isPending || !events.length}>
              {save.isPending ? 'Saving…' : 'Save webhook settings'}
            </button>
          </div>
        </form>
      </div>
    </AdminDialog>
  );
}
function WebhookLogs({ row, url, close }: { row: Subscription; url: string; close: () => void }) {
  const [status, setStatus] = useState(''),
    [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['webhook-deliveries', row.id, status],
    retry: 1,
    queryFn: ({ signal }) =>
      api<Delivery[]>(`${url}/${row.id}/deliveries${status ? '?status=' + status : ''}`, {
        signal,
      }),
  });
  const test = useMutation({
    mutationFn: () => api(`${url}/${row.id}/test`, { method: 'POST' }),
    onSuccess: () => {
      setNotice('Signed test queued. Refresh deliveries to check the response.');
      setStatus('');
      void query.refetch();
    },
  });
  const replay = useMutation({
    mutationFn: (id: string) => api(`${url}/deliveries/${id}/replay`, { method: 'POST' }),
    onSuccess: () => {
      setNotice('Event queued for replay. The original event ID is retained.');
      void query.refetch();
    },
  });
  return (
    <AdminDialog title={'Delivery logs · ' + row.name} close={close} busy={replay.isPending} drawer>
      <div className="ntf-workspace ntf-dialog-content">
        <div className="ntf-log-endpoint">
          <ExternalLink size={17} aria-hidden="true" />
          <span>{row.url}</span>
        </div>
        <NotificationError error={query.error} />
        <button
          type="button"
          disabled={test.isPending || row.status !== 'active'}
          onClick={() => test.mutate()}
        >
          Send signed test
        </button>
        <NotificationError error={test.error} />
        <div aria-live="polite">
          Latest results ·{' '}
          {['pending', 'delivered', 'dead_letter', 'cancelled']
            .map(
              (s) => statusLabel(s) + ' ' + (query.data ?? []).filter((d) => d.status === s).length,
            )
            .join(' · ')}
        </div>
        <NotificationError error={replay.error} />
        {notice && <NotificationNotice>{notice}</NotificationNotice>}
        <div className="ntf-toolbar">
          <label>
            Delivery status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['pending', 'delivered', 'dead_letter', 'cancelled'].map((s) => (
                <option key={s} value={s}>
                  {statusLabel(s)}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => void query.refetch()} disabled={query.isFetching}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh deliveries
          </button>
        </div>
        <p className="ntf-helper">
          Latest 100 deliveries. Request payloads and credentials are omitted.
        </p>
        {query.isPending ? (
          <NotificationLoading label="Loading delivery history…" />
        ) : query.isError && !query.data ? (
          <p className="ntf-helper">Delivery history is unavailable. Refresh to try again.</p>
        ) : query.data?.length ? (
          <div className="ntf-delivery-list">
            {query.data.map((d) => (
              <article key={d.id}>
                <header>
                  <strong>{eventLabel(d.event.type)}</strong>
                  <NotificationStatus ready={d.status === 'delivered'}>
                    {statusLabel(d.status)}
                  </NotificationStatus>
                </header>
                <small>{notificationDate(d.createdAt)}</small>
                <dl>
                  <div>
                    <dt>Attempts</dt>
                    <dd>{d.attempts}</dd>
                  </div>
                  <div>
                    <dt>Response</dt>
                    <dd>
                      {d.lastStatusCode ? 'HTTP ' + d.lastStatusCode : 'No response recorded'}
                    </dd>
                  </div>
                </dl>
                {d.lastError && <p className="ntf-delivery-error">{d.lastError}</p>}
                {d.status === 'dead_letter' && row.status === 'active' && (
                  <button
                    disabled={replay.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Replay this event? The receiving system must deduplicate its event ID.',
                        )
                      )
                        replay.mutate(d.id);
                    }}
                  >
                    {replay.isPending && replay.variables === d.id ? 'Queueing…' : 'Replay event'}
                  </button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <NotificationEmpty
            title="No deliveries to show"
            description="Deliveries will appear here when subscribed events are sent. Try another status filter if you are looking for an earlier event."
          />
        )}
      </div>
    </AdminDialog>
  );
}
