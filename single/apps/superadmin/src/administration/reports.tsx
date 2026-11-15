import { ownerIdentity } from '../auth.js';
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  REPORT_PACKS,
  REPORT_FREQUENCIES,
  ReportScheduleSchema,
  ReportGenerateSchema,
  type ReportFrequency,
  type ReportScheduleView,
  type ReportRecipientView,
  type ReportEmailView,
  type ReportDeliveryView,
} from '@hotelqr/contracts';
import {
  ReportLibrary,
  ReportPreferences,
  ReportStatus,
  reportDate,
  packLabel,
} from '@hotelqr/report-ui';
import { ownerApi as api, ownerBlob } from '../api.js';
import { AdminDialog } from './dialog.js';
import type { OwnerSection } from './navigation-data.js';
type Property = {
  id: string;
  name: string;
  timeZone: string;
  outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
};
type Recipients = {
  recipients: ReportRecipientView[];
  users: Array<{ id: string; name: string; email: string; allowedPacks: string[] }>;
};
const endpoint = '/api/v1/reports';
const tabs = [
  ['library', 'Report library'],
  ['schedules', 'Schedules'],
  ['deliveries', 'Delivery history'],
  ['channels', 'Delivery channels'],
] as const;
function Message({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="rpt-message rpt-message--error">
      {error.message}
    </p>
  ) : null;
}
async function download(path: string, name: string) {
  const blob = await ownerBlob(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ReportsPage({
  page,
  propertyId,
  navigate,
}: {
  page: string;
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const client = useQueryClient();
  const [editor, setEditor] = useState<ReportScheduleView | 'new' | 'generate' | null>(null);
  const [notice, setNotice] = useState('');
  const meta = useQuery({
    queryKey: ['report-meta'],
    queryFn: () => api<{ properties: Property[]; storageConfigured: boolean }>(`${endpoint}/meta`),
  });
  const property = meta.data?.properties.find((p) => p.id === propertyId);
  const recipients = useQuery({
    queryKey: ['report-recipients', propertyId],
    queryFn: () => api<Recipients>(`${endpoint}/properties/${propertyId}/recipients`),
    enabled: !!propertyId,
  });
  const schedules = useQuery({
    queryKey: ['report-schedules', propertyId],
    queryFn: () => api<ReportScheduleView[]>(`${endpoint}/schedules?propertyId=${propertyId}`),
    enabled: !!propertyId && page === 'schedules',
  });
  const action = useMutation({
    mutationFn: ({
      path,
      body,
      method = 'POST',
    }: {
      path: string;
      body?: unknown;
      method?: string;
    }) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
    onSuccess: async () => {
      setNotice('Report settings updated.');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['report-schedules'] }),
        client.invalidateQueries({ queryKey: ['report-recipients'] }),
      ]);
    },
  });
  return (
    <div className="owner-page rpt-page">
      <header className="rpt-toolbar">
        <div>
          <span className="staff-eyebrow">Reporting workspace</span>
          <h1>{tabs.find((t) => t[0] === page)?.[1] ?? 'Reports'}</h1>
          <p>
            Reliable reporting for {property?.name ?? 'your hotel'}, from daily service to the full
            financial year.
          </p>
        </div>
        <button
          onClick={() => {
            void meta.refetch();
            void schedules.refetch();
            void recipients.refetch();
          }}
        >
          Refresh
        </button>
      </header>
      <nav className="rpt-tabs" aria-label="Reporting pages">
        {tabs.map(([key, label]) => (
          <a
            key={key}
            className="rpt-button"
            href={`/reports/${key}`}
            aria-current={key === page ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate(`reports/${key}`);
            }}
          >
            {label}
          </a>
        ))}
      </nav>
      {meta.isError && (
        <p role="alert" className="rpt-message rpt-message--error">
          {meta.error.message}
          <button onClick={() => void meta.refetch()}>Retry</button>
        </p>
      )}
      {meta.data && !meta.data.storageConfigured && (
        <p className="rpt-message rpt-message--warning">
          Private report storage needs configuration before reports can be generated. Open Delivery
          channels to check the connection.
        </p>
      )}
      {notice && (
        <p role="status" className="rpt-message">
          {notice}
        </p>
      )}
      <Message error={action.error} />
      {page === 'library' && (
        <>
          <ReportLibrary
            request={api}
            savedViewKey={ownerIdentity()?.id}
            outlets={property?.outlets}
            download={download}
            propertyId={propertyId}
            onGenerate={() => setEditor('generate')}
          />
          <ReportPreferences request={api} />
        </>
      )}
      {page === 'schedules' && (
        <>
          <div className="rpt-toolbar">
            <div>
              <h2>Automatic reporting</h2>
              <p>
                Six calendar schedules, local delivery times, and explicit recipient permissions.
              </p>
            </div>
            <button className="rpt-primary" onClick={() => setEditor('new')}>
              Create schedule
            </button>
          </div>
          {schedules.isLoading ? (
            <p role="status">Loading schedules…</p>
          ) : schedules.isError ? (
            <p role="alert">
              {schedules.error.message}
              <button onClick={() => void schedules.refetch()}>Retry</button>
            </p>
          ) : (
            <div className="rpt-schedule-grid">
              {schedules.data?.map((s) => (
                <article className="rpt-card" key={s.id}>
                  <div className="rpt-toolbar">
                    <ReportStatus value={s.status} />
                    <strong>{REPORT_FREQUENCIES.find((f) => f.id === s.frequency)?.name}</strong>
                  </div>
                  <h2>{s.title}</h2>
                  <p>{packLabel(s.pack)}</p>
                  <dl>
                    <dt>Next delivery</dt>
                    <dd>{s.status === 'active' ? reportDate(s.nextRunAt) : 'Paused'}</dd>
                    <dt>Local time</dt>
                    <dd>
                      {s.localTime} · {s.timeZone}
                    </dd>
                    <dt>Channels</dt>
                    <dd>
                      {s.channels.map((c) => (c === 'in_app' ? 'In-app' : 'Email')).join(', ')}
                    </dd>
                    <dt>Formats</dt>
                    <dd>{s.formats.join(', ').toUpperCase()}</dd>
                    <dt>Retention</dt>
                    <dd>{s.retentionDays} days</dd>
                    <dt>Recipients</dt>
                    <dd>{s.recipientIds.length}</dd>
                  </dl>
                  {s.lastError && <p className="rpt-message rpt-message--warning">{s.lastError}</p>}
                  <div className="rpt-actions">
                    <button onClick={() => setEditor(s)}>Edit schedule</button>
                    {s.status === 'active' ? (
                      <button
                        disabled={action.isPending}
                        onClick={() =>
                          void action.mutate({
                            path: `${endpoint}/schedules/${s.id}/pause`,
                            body: { revision: s.revision },
                          })
                        }
                      >
                        Pause
                      </button>
                    ) : (
                      <button
                        disabled={action.isPending}
                        onClick={() => {
                          const { propertyId: _, ...body } = ReportScheduleSchema.strip().parse({
                            ...s,
                            status: 'active',
                          });
                          void action.mutate({
                            path: `${endpoint}/schedules/${s.id}`,
                            method: 'PUT',
                            body: { ...body, revision: s.revision },
                          });
                        }}
                      >
                        Resume
                      </button>
                    )}
                    {s.status === 'paused' && (
                      <button
                        disabled={action.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Delete this paused schedule? Existing reports and history will remain.',
                            )
                          )
                            void action.mutate({
                              path: `${endpoint}/schedules/${s.id}`,
                              method: 'DELETE',
                              body: { revision: s.revision },
                            });
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          {!schedules.isLoading && !schedules.isError && !schedules.data?.length && (
            <section className="rpt-card rpt-empty">
              <h2>No schedules yet</h2>
              <p>
                Create daily, weekly, monthly, quarterly, semiannual or annual reports. New
                schedules start paused so you can review the next three delivery dates.
              </p>
            </section>
          )}
          <section className="rpt-card">
            <h2>Calendar defaults</h2>
            <div className="rpt-check-grid">
              {REPORT_FREQUENCIES.map((f) => (
                <div key={f.id}>
                  <h3>{f.name}</h3>
                  <p>
                    {f.id === 'daily'
                      ? 'Previous local day'
                      : f.id === 'weekly'
                        ? 'Previous complete week'
                        : f.id === 'monthly'
                          ? 'Previous calendar month'
                          : f.id === 'quarterly'
                            ? 'Previous fiscal quarter'
                            : f.id === 'semiannual'
                              ? 'Previous fiscal half-year'
                              : 'Previous fiscal year'}
                    <br />
                    {f.id === 'weekly'
                      ? 'First day of next week'
                      : f.id === 'daily'
                        ? 'Every day'
                        : `Day ${f.day} after period ends`}{' '}
                    · {f.time} local
                  </p>
                </div>
              ))}
            </div>
            <p>
              Missed deliveries catch up the latest three periods. Older periods remain available as
              on-demand reports. A closing grace period can delay generation to allow
              reconciliation.
            </p>
          </section>
        </>
      )}
      {page === 'deliveries' && <DeliveryHistory propertyId={propertyId} />}
      {page === 'channels' && (
        <>
          <Channels propertyId={propertyId} />
          <Recipients
            propertyId={propertyId}
            data={recipients.data}
            error={recipients.error}
            property={property}
            refresh={() => void recipients.refetch()}
          />
          <ReportPreferences request={api} />
        </>
      )}
      {editor && property && (
        <ReportEditor
          key={typeof editor === 'object' ? editor.id : editor}
          property={property}
          schedule={typeof editor === 'object' ? editor : undefined}
          scheduled={editor !== 'generate'}
          recipients={recipients.data?.recipients ?? []}
          close={() => setEditor(null)}
          saved={() => {
            setEditor(null);
            setNotice(
              'Saved. Reports run in the background; notification and delivery history will update automatically.',
            );
            void client.invalidateQueries({ queryKey: ['report-schedules'] });
            void client.invalidateQueries({ queryKey: ['report-library'] });
          }}
        />
      )}
      {editor && !property && (
        <p role="alert">Wait for the property settings to load before creating a report.</p>
      )}
    </div>
  );
}
function ReportEditor({
  property,
  schedule,
  scheduled,
  recipients,
  close,
  saved,
}: {
  property: Property;
  schedule?: ReportScheduleView;
  scheduled: boolean;
  recipients: ReportRecipientView[];
  close: () => void;
  saved: () => void;
}) {
  const [frequency, setFrequency] = useState<ReportFrequency>(schedule?.frequency ?? 'daily');
  const [pack, setPack] = useState(schedule?.pack ?? 'management');
  const [preview, setPreview] = useState<Array<{ from: string; to: string; runAt: string }>>([]);
  const [previewError, setPreviewError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [requestKey] = useState(() => crypto.randomUUID());
  const defaults = REPORT_FREQUENCIES.find((f) => f.id === frequency)!;
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('en-CA', {
    timeZone: property.timeZone,
  });
  const values = (form: HTMLFormElement) => {
    const fd = new FormData(form);
    return {
      propertyId: property.id,
      title: String(fd.get('title')),
      pack,
      timeZone: String(fd.get('timeZone')),
      outletIds: fd.getAll('outlets').map(String),
      formats: fd.getAll('formats').map(String),
      recipientIds: fd.getAll('recipients').map(String),
      channels: fd.getAll('channels').map(String),
      retentionDays: Number(fd.get('retentionDays')),
      ...(scheduled
        ? {
            frequency,
            localTime: String(fd.get('localTime')),
            weekStart: Number(fd.get('weekStart')),
            fiscalStartMonth: Number(fd.get('fiscalStartMonth')),
            deliveryDay: Number(fd.get('deliveryDay') ?? 1),
            graceHours: Number(fd.get('graceHours')),
            status: String(fd.get('status')),
          }
        : { from: String(fd.get('from')), to: String(fd.get('to')) }),
    };
  };
  const mutation = useMutation({
    mutationFn: async (input: unknown) => {
      if (scheduled) {
        const parsed = ReportScheduleSchema.parse(input);
        if (schedule) {
          const { propertyId: _, ...body } = parsed;
          return api(`${endpoint}/schedules/${schedule.id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...body, revision: schedule.revision }),
          });
        }
        return api(`${endpoint}/schedules`, { method: 'POST', body: JSON.stringify(parsed) });
      }
      return api(`${endpoint}/runs`, {
        method: 'POST',
        headers: { 'idempotency-key': requestKey },
        body: JSON.stringify(ReportGenerateSchema.parse(input)),
      });
    },
    onSuccess: saved,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mutation.isPending) mutation.mutate(values(event.currentTarget));
  };
  return (
    <AdminDialog
      title={
        scheduled
          ? schedule
            ? 'Edit report schedule'
            : 'Create report schedule'
          : 'Generate report'
      }
      close={close}
      busy={mutation.isPending || previewing}
      drawer
    >
      <form
        className="rpt-form"
        onSubmit={submit}
        onChange={() => {
          setPreview([]);
          setPreviewError('');
        }}
      >
        <Message error={mutation.error} />
        <label>
          Report title
          <input
            name="title"
            required
            minLength={2}
            maxLength={120}
            defaultValue={schedule?.title ?? 'Hotel performance report'}
          />
        </label>
        <label>
          Report pack
          <select value={pack} onChange={(e) => setPack(e.target.value as typeof pack)}>
            {REPORT_PACKS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <small>{REPORT_PACKS.find((p) => p.id === pack)?.description}</small>
        </label>
        <div className="rpt-form-grid">
          <label>
            Time zone
            <input
              name="timeZone"
              required
              defaultValue={schedule?.timeZone ?? property.timeZone}
              maxLength={80}
            />
          </label>
          <label>
            Retention in days
            <input
              type="number"
              name="retentionDays"
              min={1}
              max={2190}
              required
              defaultValue={schedule?.retentionDays ?? 90}
            />
          </label>
        </div>
        {scheduled ? (
          <>
            <div className="rpt-form-grid">
              <label>
                Frequency
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as ReportFrequency)}
                >
                  {REPORT_FREQUENCIES.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Delivery time (local)
                <input
                  key={frequency}
                  name="localTime"
                  type="time"
                  required
                  defaultValue={
                    schedule?.frequency === frequency ? schedule.localTime : defaults.time
                  }
                />
              </label>
              <label>
                Week starts
                <select name="weekStart" defaultValue={schedule?.weekStart ?? 1}>
                  {[
                    'Monday',
                    'Tuesday',
                    'Wednesday',
                    'Thursday',
                    'Friday',
                    'Saturday',
                    'Sunday',
                  ].map((d, i) => (
                    <option key={d} value={i + 1}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Fiscal year starts
                <select name="fiscalStartMonth" defaultValue={schedule?.fiscalStartMonth ?? 1}>
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {new Intl.DateTimeFormat('en', { month: 'long' }).format(
                        new Date(2024, i, 1),
                      )}
                    </option>
                  ))}
                </select>
              </label>
              {!['daily', 'weekly'].includes(frequency) ? (
                <label>
                  Delivery day after period end
                  <input
                    key={'day-' + frequency}
                    name="deliveryDay"
                    type="number"
                    required
                    min={1}
                    max={28}
                    defaultValue={
                      schedule?.frequency === frequency ? schedule.deliveryDay : defaults.day
                    }
                  />
                </label>
              ) : (
                <input name="deliveryDay" type="hidden" value={1} />
              )}
              <label>
                Closing grace period (hours)
                <input
                  type="number"
                  name="graceHours"
                  min={0}
                  max={168}
                  required
                  defaultValue={schedule?.graceHours ?? 0}
                />
              </label>
              <label>
                Schedule status
                <select name="status" defaultValue={schedule?.status ?? 'paused'}>
                  <option value="paused">Paused · review before enabling</option>
                  <option value="active">Active</option>
                </select>
              </label>
            </div>
          </>
        ) : (
          <div className="rpt-form-grid">
            <label>
              From (inclusive)
              <input name="from" type="date" required defaultValue={yesterday} />
            </label>
            <label>
              To (inclusive)
              <input name="to" type="date" required defaultValue={yesterday} />
            </label>
          </div>
        )}
        <fieldset>
          <legend>Outlet scope</legend>
          <p>
            Leave outlets unselected for the complete property. Access reports always require
            property-wide scope.
          </p>
          <div className="rpt-check-grid">
            {property.outlets.map((o) => (
              <label className="rpt-check" key={o.id}>
                <input
                  name="outlets"
                  type="checkbox"
                  value={o.id}
                  defaultChecked={schedule?.outletIds.includes(o.id)}
                  disabled={pack === 'access'}
                />
                {o.nameI18n.en ?? Object.values(o.nameI18n)[0] ?? 'Outlet'}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Download formats</legend>
          <div className="rpt-check-grid">
            {['pdf', 'xlsx', 'csv', 'json', 'zip'].map((f) => (
              <label key={f} className="rpt-check">
                <input
                  type="checkbox"
                  name="formats"
                  value={f}
                  defaultChecked={
                    schedule
                      ? schedule.formats.includes(f as 'pdf')
                      : ['pdf', 'xlsx', 'csv'].includes(f)
                  }
                />
                {f.toUpperCase()}
                {f === 'zip' ? ' · complete export bundle' : ''}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Notification channels</legend>
          {[
            ['in_app', 'In-app notifications'],
            ['email', 'Email · verified channel and recipients required'],
          ].map(([value, label]) => (
            <label className="rpt-check" key={value}>
              <input
                type="checkbox"
                name="channels"
                value={value}
                defaultChecked={
                  schedule ? schedule.channels.includes(value as 'email') : value === 'in_app'
                }
              />
              {label}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Recipients</legend>
          <p>
            Leave unselected to send to your own account. Manage permissions and verify email
            addresses in Delivery channels.
          </p>
          {recipients
            .filter((r) => !r.revokedAt && r.packs.includes(pack))
            .map((r) => (
              <label className="rpt-check" key={r.id}>
                <input
                  name="recipients"
                  type="checkbox"
                  value={r.id}
                  defaultChecked={schedule?.recipientIds.includes(r.id)}
                />
                <span>
                  {r.user.name}
                  <small>
                    {r.user.email} · {r.emailVerifiedAt ? 'Email verified' : 'In-app available'}
                  </small>
                </span>
              </label>
            ))}
        </fieldset>
        {scheduled && (
          <section className="rpt-card">
            <button
              type="button"
              disabled={previewing || mutation.isPending}
              onClick={async (e) => {
                const form = e.currentTarget.form!;
                setPreviewError('');
                setPreviewing(true);
                try {
                  const input = ReportScheduleSchema.parse(values(form));
                  const result = await api<{
                    occurrences: Array<{ from: string; to: string; runAt: string }>;
                  }>(`${endpoint}/schedules/preview`, {
                    method: 'POST',
                    body: JSON.stringify(input),
                  });
                  setPreview(result.occurrences);
                } catch (e) {
                  setPreviewError(
                    e instanceof Error ? e.message : 'The schedule could not be previewed.',
                  );
                } finally {
                  setPreviewing(false);
                }
              }}
            >
              {previewing ? 'Checking calendar…' : 'Preview next three deliveries'}
            </button>
            {previewError && <p role="alert">{previewError}</p>}
            {preview.map((p, i) => (
              <p key={i}>
                <strong>{reportDate(p.runAt)}</strong>
                <br />
                Report period: {p.from} – {p.to}
              </p>
            ))}
          </section>
        )}
        <div className="rpt-actions">
          <button type="submit" className="rpt-primary" disabled={mutation.isPending || previewing}>
            {mutation.isPending ? 'Saving…' : scheduled ? 'Save schedule' : 'Generate report'}
          </button>
          <button type="button" disabled={mutation.isPending || previewing} onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}
function DeliveryHistory({ propertyId }: { propertyId: string }) {
  const client = useQueryClient();
  const [status, setStatus] = useState(''),
    [cursor, setCursor] = useState<string>(),
    [history, setHistory] = useState<Array<string | undefined>>([]);
  const query = useQuery({
    queryKey: ['report-deliveries', propertyId, status, cursor],
    queryFn: () =>
      api<{ items: ReportDeliveryView[]; nextCursor: string | null }>(
        `${endpoint}/deliveries?${new URLSearchParams({ propertyId, limit: '25', ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) })}`,
      ),
    refetchInterval: 15_000,
  });
  const retry = useMutation({
    mutationFn: ({ id, unknown }: { id: string; unknown: boolean }) =>
      api(`${endpoint}/deliveries/${id}/retry`, {
        method: 'POST',
        body: JSON.stringify({ acknowledgeUnknown: unknown }),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['report-deliveries'] }),
  });
  return (
    <>
      <div className="rpt-toolbar">
        <div>
          <h2>Delivery history</h2>
          <p>
            Accepted means the email provider accepted the message. Delivery confirmation requires
            an authenticated provider event.
          </p>
        </div>
        <label>
          Delivery status
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setCursor(undefined);
              setHistory([]);
            }}
          >
            <option value="">All deliveries</option>
            {[
              'pending',
              'sending',
              'accepted',
              'delivered',
              'failed',
              'unknown',
              'bounced',
              'complained',
              'cancelled',
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <Message error={query.error} />
      <Message error={retry.error} />
      {query.isLoading ? (
        <p role="status">Loading delivery history…</p>
      ) : (
        <div
          className="rpt-table-scroll"
          role="region"
          aria-label="Report delivery history"
          tabIndex={0}
        >
          <table>
            <caption className="rpt-sr-only">Report delivery history</caption>
            <thead>
              <tr>
                <th scope="col">Report / recipient</th>
                <th scope="col">Channel</th>
                <th scope="col">Status</th>
                <th scope="col">Attempts</th>
                <th scope="col">Last update</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {query.data?.items.map((d) => (
                <tr key={d.id}>
                  <th scope="row">
                    {d.run.title}
                    <small>
                      {d.recipient.user.name} · {d.recipient.user.email}
                    </small>
                  </th>
                  <td>
                    {d.channel === 'in_app' ? 'In-app' : 'Email'}
                    {d.channel === 'email' && (
                      <small>
                        {d.provider ?? 'smtp'}
                        {d.providerMessageId && (
                          <span className="rpt-key"> · {d.providerMessageId}</span>
                        )}
                      </small>
                    )}
                  </td>
                  <td>
                    <ReportStatus value={d.status} />
                    {d.lastError && <small>{d.lastError}</small>}
                  </td>
                  <td>{d.attempts}</td>
                  <td>{reportDate(d.deliveredAt ?? d.createdAt)}</td>
                  <td>
                    {['failed', 'unknown', 'cancelled'].includes(d.status) && (
                      <button
                        disabled={retry.isPending}
                        onClick={() => {
                          if (
                            d.status !== 'unknown' ||
                            window.confirm(
                              'Delivery was interrupted and this email may already have arrived. Retry with the risk of sending a duplicate?',
                            )
                          )
                            retry.mutate({ id: d.id, unknown: d.status === 'unknown' });
                        }}
                      >
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!query.data?.items.length && !query.isError && (
            <p className="rpt-empty">No report deliveries match this filter.</p>
          )}
        </div>
      )}
      <nav className="rpt-pagination" aria-label="Delivery history pages">
        <button
          disabled={!history.length || query.isFetching}
          onClick={() => {
            setCursor(history.at(-1));
            setHistory((h) => h.slice(0, -1));
          }}
        >
          Previous
        </button>
        <span>Page {history.length + 1}</span>
        <button
          disabled={!query.data?.nextCursor || query.isFetching}
          onClick={() => {
            setHistory((h) => [...h, cursor]);
            setCursor(query.data!.nextCursor!);
          }}
        >
          Next
        </button>
      </nav>
    </>
  );
}
function Channels({ propertyId }: { propertyId: string }) {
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
          <h2>Private storage and email providers</h2>
          <p>In-app notifications work independently of the email connection.</p>
        </div>
        <button disabled={!row} onClick={() => setEditing(true)}>
          Configure email provider
        </button>
      </div>
      <Message error={query.error} />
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
                <span>Private report storage</span>
                <strong>{row.storageConfigured ? 'Configured' : 'Needs configuration'}</strong>
                <button
                  disabled={action.isPending}
                  onClick={() => action.mutate({ suffix: 'storage/test' })}
                >
                  Test private storage
                </button>
              </section>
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
    <AdminDialog title="Report email provider" close={close} busy={save.isPending}>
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
function Recipients({
  propertyId,
  data,
  error,
  property,
  refresh,
}: {
  propertyId: string;
  data?: Recipients;
  error: Error | null;
  property?: Property;
  refresh: () => void;
}) {
  const [editor, setEditor] = useState<ReportRecipientView | 'new' | null>(null);
  const action = useMutation({
    mutationFn: ({
      id,
      method = 'POST',
      suffix = '',
      body,
    }: {
      id: string;
      method?: string;
      suffix?: string;
      body?: unknown;
    }) =>
      api(`${endpoint}/recipients/${id}${suffix}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    onSuccess: refresh,
  });
  return (
    <section className="rpt-card">
      <div className="rpt-toolbar">
        <div>
          <h2>Recipient access</h2>
          <p>
            Grant only the report packs and outlets each person needs. Download permissions are
            checked again on every request.
          </p>
        </div>
        <div className="rpt-actions">
          <button
            disabled={action.isPending}
            onClick={() => {
              void api(`${endpoint}/properties/${propertyId}/recipients/self`, { method: 'POST' })
                .then(refresh)
                .catch((e) => window.alert(e.message));
            }}
          >
            Add my owner account
          </button>
          <button className="rpt-primary" disabled={!data} onClick={() => setEditor('new')}>
            Add recipient
          </button>
        </div>
      </div>
      <Message error={error} />
      <Message error={action.error} />
      <div className="rpt-table-scroll" role="region" aria-label="Report recipients" tabIndex={0}>
        <table>
          <caption className="rpt-sr-only">Report recipient permissions</caption>
          <thead>
            <tr>
              <th scope="col">Staff member</th>
              <th scope="col">Report access</th>
              <th scope="col">Notifications</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {data?.recipients.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  {r.user.name}
                  <small>{r.user.email}</small>
                  {r.revokedAt && <ReportStatus value="revoked" />}
                </th>
                <td>
                  {r.packs.map(packLabel).join(', ')}
                  <small>
                    {r.outletIds.length
                      ? `${r.outletIds.length} selected outlets`
                      : 'Property-wide'}
                  </small>
                </td>
                <td>
                  {r.inAppEnabled ? 'In-app enabled' : 'In-app disabled'}
                  <small>
                    {r.emailEnabled ? 'Email enabled' : 'Email disabled'} ·{' '}
                    {r.emailVerifiedAt ? 'Verified' : 'Not verified'}
                  </small>
                  {r.suppressedReason && <small>Suppressed: {r.suppressedReason}</small>}
                </td>
                <td>
                  <div className="rpt-actions">
                    <button onClick={() => setEditor(r)}>Edit</button>
                    {!r.revokedAt && (
                      <button
                        disabled={action.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Revoke this person’s report access and cancel pending deliveries?',
                            )
                          )
                            action.mutate({ id: r.id, method: 'DELETE' });
                        }}
                      >
                        Revoke
                      </button>
                    )}
                    <button
                      disabled={action.isPending || !!r.revokedAt}
                      onClick={() => action.mutate({ id: r.id, suffix: '/verification' })}
                    >
                      Send verification email
                    </button>
                    <button
                      disabled={action.isPending}
                      onClick={() => {
                        const reason = window.prompt(
                          'Reason for changing email suppression (at least 8 characters)',
                        );
                        if (reason && reason.trim().length >= 8)
                          action.mutate({
                            id: r.id,
                            suffix: '/suppression',
                            body: { suppressed: !r.suppressedReason, reason: reason.trim() },
                          });
                      }}
                    >
                      {r.suppressedReason ? 'Restore email' : 'Suppress email'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data?.recipients.length && !error && (
          <p className="rpt-empty">No report recipients configured.</p>
        )}
      </div>
      {editor && data && property && (
        <RecipientEditor
          propertyId={propertyId}
          data={data}
          property={property}
          row={editor === 'new' ? undefined : editor}
          close={() => setEditor(null)}
          saved={() => {
            setEditor(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}
function RecipientEditor({
  propertyId,
  data,
  property,
  row,
  close,
  saved,
}: {
  propertyId: string;
  data: Recipients;
  property: Property;
  row?: ReportRecipientView;
  close: () => void;
  saved: () => void;
}) {
  const [userId, setUserId] = useState(
    row?.userId ?? data.users.find((u) => u.allowedPacks.length)?.id ?? '',
  );
  const allowed = data.users.find((u) => u.id === userId)?.allowedPacks ?? [];
  const save = useMutation({
    mutationFn: (body: unknown) =>
      api(`${endpoint}/properties/${propertyId}/recipients`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: saved,
  });
  return (
    <AdminDialog
      title={row ? 'Edit report recipient' : 'Add report recipient'}
      close={close}
      busy={save.isPending}
    >
      <form
        className="rpt-form"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          save.mutate({
            userId,
            packs: fd.getAll('packs').map(String),
            outletIds: fd.getAll('outlets').map(String),
            emailEnabled: fd.has('email'),
            inAppEnabled: fd.has('inapp'),
            ...(row ? { revision: row.revision } : {}),
          });
        }}
      >
        <Message error={save.error} />
        <label>
          Active staff member
          <select
            required
            value={userId}
            disabled={!!row}
            onChange={(e) => setUserId(e.target.value)}
          >
            {data.users
              .filter((u) => u.allowedPacks.length)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.email}
                </option>
              ))}
          </select>
        </label>
        <fieldset key={userId}>
          <legend>Report permissions</legend>
          {REPORT_PACKS.filter((p) => allowed.includes(p.id)).map((p) => (
            <label className="rpt-check" key={p.id}>
              <input
                name="packs"
                type="checkbox"
                value={p.id}
                defaultChecked={row?.packs.includes(p.id)}
              />
              {p.name}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Outlet restrictions</legend>
          <p>
            Leave unselected only if this person has property-wide access. Outlet grants must fit
            their current staff assignment.
          </p>
          {property.outlets.map((o) => (
            <label className="rpt-check" key={o.id}>
              <input
                name="outlets"
                type="checkbox"
                value={o.id}
                defaultChecked={row?.outletIds.includes(o.id)}
              />
              {o.nameI18n.en ?? Object.values(o.nameI18n)[0]}
            </label>
          ))}
        </fieldset>
        <label className="rpt-check">
          <input name="inapp" type="checkbox" defaultChecked={row?.inAppEnabled ?? true} />
          In-app notifications
        </label>
        <label className="rpt-check">
          <input name="email" type="checkbox" defaultChecked={row?.emailEnabled ?? false} />
          Email notifications · recipient verification required
        </label>
        <div className="rpt-actions">
          <button className="rpt-primary" disabled={save.isPending}>
            Save recipient
          </button>
          <button type="button" disabled={save.isPending} onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}
