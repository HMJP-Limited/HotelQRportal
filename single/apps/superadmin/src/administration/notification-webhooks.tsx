import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PublicWebhookEventSchema, type PublicWebhookEvent } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import { AdminDialog } from './dialog.js';
import type { OwnerSection } from './navigation-data.js';
import { NotificationWorkspace, NotificationError } from './notification-layout.js';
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
    queryFn: () => api<Subscription[]>(url),
  });
  const [edit, setEdit] = useState<Subscription | null | undefined>(undefined),
    [logs, setLogs] = useState<Subscription | null>(null),
    [secret, setSecret] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  const action = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) =>
      api<{ secret?: string }>(url + path, {
        method,
        body: body ? JSON.stringify(body) : undefined,
      }),
    onSuccess: (data) => {
      if (data.secret) setSecret(data.secret);
      setNotice('Webhook settings updated.');
      void query.refetch();
    },
  });
  const rows = query.data ?? [];
  return (
    <NotificationWorkspace
      page="notifications/webhooks"
      navigate={navigate}
      summary={[
        ['Endpoints', String(rows.length)],
        ['Active', String(rows.filter((r) => r.status === 'active').length)],
        ['Event types', String(PublicWebhookEventSchema.options.length)],
        ['Signing', 'HMAC-SHA256'],
      ]}
    >
      <NotificationError error={query.error} />
      {query.isError && (
        <button onClick={() => void query.refetch()}>Retry loading webhooks</button>
      )}
      <NotificationError error={action.error} />
      {notice && (
        <p className="ntf-notice" role="status">
          {notice}
        </p>
      )}
      <section className="ntf-panel">
        <div className="ntf-actions">
          <div>
            <h2>Outbound webhooks</h2>
            <p>
              Send selected order, payment and PMS events to your integrations. Each endpoint has
              its own signing secret.
            </p>
          </div>
          <button className="ntf-primary" onClick={() => setEdit(null)}>
            Add webhook endpoint
          </button>
        </div>
        {query.isLoading ? (
          <p role="status">Loading endpoints…</p>
        ) : rows.length ? (
          <div className="ntf-table-wrap" role="region" aria-label="Webhook endpoints" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Events</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                      <small>{row.url}</small>
                    </td>
                    <td>{row.events.length} selected</td>
                    <td>{row.status === 'active' ? 'Active' : 'Disabled'}</td>
                    <td>
                      <div className="ntf-actions">
                        <button onClick={() => setEdit(row)}>Edit</button>
                        <button onClick={() => setLogs(row)}>Delivery logs</button>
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
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No endpoints configured. Add an HTTPS endpoint to connect an external system.</p>
        )}
      </section>
      <aside className="ntf-panel">
        <h2>Verify every delivery</h2>
        <p>
          Use the webhook-id, webhook-timestamp and webhook-signature headers. Verify the
          HMAC-SHA256 signature over the exact request body using your secret. Deduplicate by event
          ID and reject stale timestamps.
        </p>
        <code>HMAC-SHA256(secret, eventId + "." + timestamp + "." + rawBody)</code>
        <p>
          Signatures use base64url and the v1= prefix. Deliveries retry with backoff; inspect
          dead-letter deliveries before replaying. Replayed events keep their original ID.
        </p>
      </aside>
      {edit !== undefined && (
        <WebhookEditor
          row={edit}
          url={url}
          close={() => setEdit(undefined)}
          saved={(data) => {
            setEdit(undefined);
            if (data.secret) setSecret(data.secret);
            setNotice('Webhook endpoint saved.');
            void query.refetch();
          }}
        />
      )}
      {logs && <WebhookLogs row={logs} url={url} close={() => setLogs(null)} />}
      {secret && (
        <AdminDialog title="Webhook signing secret · shown once" close={() => setSecret(null)}>
          <p>Save this secret in your receiving application. It cannot be viewed again.</p>
          <code style={{ overflowWrap: 'anywhere', display: 'block' }}>{secret}</code>
          <button onClick={() => setSecret(null)}>I have saved the secret</button>
        </AdminDialog>
      )}
    </NotificationWorkspace>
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
      <div className="ntf-workspace ntf-webhooks">
        <form
          className="ntf-panel"
          onSubmit={(e) => {
            e.preventDefault();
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
          <label>
            Endpoint name
            <input name="name" required maxLength={100} defaultValue={row?.name ?? ''} />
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
          <fieldset>
            <legend>Dispatch events</legend>
            <div className="ntf-event-list">
              {PublicWebhookEventSchema.options.map((event) => (
                <label className="ntf-event" key={event}>
                  <input
                    type="checkbox"
                    checked={events.includes(event)}
                    onChange={(e) =>
                      setEvents(
                        e.target.checked ? [...events, event] : events.filter((v) => v !== event),
                      )
                    }
                  />
                  {event}
                </label>
              ))}
            </div>
          </fieldset>
          <p>
            Choose at least one event. New endpoints start disabled so you can install the generated
            secret before activating delivery. Blank credentials are never copied from another
            endpoint.
          </p>
          <div className="ntf-actions">
            <button className="ntf-primary" disabled={save.isPending || !events.length}>
              Save webhook settings
            </button>
            <button type="button" disabled={save.isPending} onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </AdminDialog>
  );
}
function WebhookLogs({ row, url, close }: { row: Subscription; url: string; close: () => void }) {
  const [status, setStatus] = useState('');
  const query = useQuery({
    queryKey: ['webhook-deliveries', row.id, status],
    queryFn: () =>
      api<Delivery[]>(`${url}/${row.id}/deliveries${status ? '?status=' + status : ''}`),
  });
  const replay = useMutation({
    mutationFn: (id: string) => api(`${url}/deliveries/${id}/replay`, { method: 'POST' }),
    onSuccess: () => void query.refetch(),
  });
  return (
    <AdminDialog title={'Delivery logs · ' + row.name} close={close} busy={replay.isPending} drawer>
      <div className="ntf-workspace ntf-webhooks">
        <section className="ntf-panel">
          <NotificationError error={query.error} />
          <NotificationError error={replay.error} />
          <label>
            Delivery status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['pending', 'delivered', 'dead_letter', 'cancelled'].map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          <p>Latest 100 deliveries. Request payloads and credentials are omitted from this view.</p>
          <div
            className="ntf-table-wrap"
            role="region"
            aria-label="Webhook delivery history"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>Event / created</th>
                  <th>Delivery</th>
                  <th>Attempts</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {query.data?.map((d) => (
                  <tr key={d.id}>
                    <td>
                      {d.event.type}
                      <small>{new Date(d.createdAt).toLocaleString()}</small>
                    </td>
                    <td>
                      {d.status}
                      <small>{d.lastStatusCode ? 'HTTP ' + d.lastStatusCode : ''}</small>
                      <small>{d.lastError}</small>
                    </td>
                    <td>{d.attempts}</td>
                    <td>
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
                          Replay event
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {query.isLoading ? (
            <p role="status">Loading delivery history…</p>
          ) : (
            !query.data?.length && <p>No deliveries match this filter.</p>
          )}
          <button onClick={() => void query.refetch()}>Refresh deliveries</button>
        </section>
      </div>
    </AdminDialog>
  );
}
