import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import {
  Archive,
  ArrowUpRight,
  CalendarClock,
  FileText,
  Mail,
  RefreshCw,
  Users,
  ShieldCheck,
  CheckCircle2,
  PauseCircle,
  Clock3,
} from 'lucide-react';
import './reports-redesign.css';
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
const tabIcons = {
  library: FileText,
  schedules: CalendarClock,
  recipients: Users,
  deliveries: Archive,
};
const pageCopy: Record<string, string> = {
  library: 'Find, review and download your hotel’s reports in one place.',
  schedules:
    'Deliver the right report at the right time, from daily service to the financial year.',
  recipients: 'Choose who receives reports and the information each person can access.',
  deliveries: 'Track each notification, investigate failures and follow up with confidence.',
};
const tabs = [
  ['library', 'Report library'],
  ['schedules', 'Schedules'],
  ['recipients', 'Recipients'],
  ['deliveries', 'Delivery history'],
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
  const [scheduleSearch, setScheduleSearch] = useState(''),
    [scheduleStatus, setScheduleStatus] = useState('');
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
    enabled: !!propertyId,
    refetchInterval: 30_000,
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
    <div className="owner-page rpt-page rpt-workspace">
      <header className="rpt-hero">
        <div>
          <span className="rpt-eyebrow">
            <FileText aria-hidden="true" />
            Reporting workspace
          </span>
          <h1>{tabs.find((t) => t[0] === page)?.[1] ?? 'Reports'}</h1>
          <p>{pageCopy[page]}</p>
        </div>
        <div className="rpt-hero-actions">
          <span className="rpt-scope">
            <span />
            {property?.name ?? 'Selected hotel'}
          </span>
          <button
            aria-label="Refresh reporting data"
            onClick={() => {
              void client.invalidateQueries({ queryKey: ['report-library'] });
              void client.invalidateQueries({ queryKey: ['report-deliveries'] });
              void meta.refetch();
              void schedules.refetch();
              void recipients.refetch();
            }}
          >
            <RefreshCw aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>
      <nav className="rpt-tabs" aria-label="Reporting pages">
        {tabs.map(([key, label]) => {
          const Icon = tabIcons[key];
          return (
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
              <Icon aria-hidden="true" />
              {label}
            </a>
          );
        })}
      </nav>
      {meta.isError && (
        <p role="alert" className="rpt-message rpt-message--error">
          {meta.error.message}
          <button onClick={() => void meta.refetch()}>Retry</button>
        </p>
      )}
      {meta.data && !meta.data.storageConfigured && (
        <p className="rpt-message rpt-message--warning">
          Private report storage needs configuration before reports can be generated.{' '}
          <a
            href="/reports/recipients"
            onClick={(e) => {
              e.preventDefault();
              navigate('reports/recipients');
            }}
          >
            Check report storage
          </a>
          .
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
          <div className="rpt-metrics" aria-label="Schedule summary">
            <section>
              <CalendarClock aria-hidden="true" />
              <span>All schedules</span>
              <strong>{schedules.data?.length ?? '—'}</strong>
              <small>For this hotel</small>
            </section>
            <section>
              <CheckCircle2 aria-hidden="true" />
              <span>Active</span>
              <strong>{schedules.data?.filter((s) => s.status === 'active').length ?? '—'}</strong>
              <small>Automatic delivery enabled</small>
            </section>
            <section>
              <PauseCircle aria-hidden="true" />
              <span>Paused</span>
              <strong>{schedules.data?.filter((s) => s.status === 'paused').length ?? '—'}</strong>
              <small>Ready for your review</small>
            </section>
          </div>
          <section className="rpt-card">
            <div className="rpt-toolbar">
              <div>
                <h2>Your schedules</h2>
                <p>Manage timing, recipients and delivery channels for each report.</p>
              </div>
              <button className="rpt-primary" onClick={() => setEditor('new')}>
                Create schedule
              </button>
            </div>
            <div className="rpt-form-grid rpt-schedule-filters">
              <label>
                Search schedules
                <input
                  type="search"
                  placeholder="Search by title or report pack…"
                  value={scheduleSearch}
                  onChange={(e) => setScheduleSearch(e.target.value)}
                />
              </label>
              <label>
                Schedule status
                <select value={scheduleStatus} onChange={(e) => setScheduleStatus(e.target.value)}>
                  <option value="">All schedules</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                </select>
              </label>
            </div>
            {schedules.isLoading ? (
              <LoadingSkeleton label="Loading schedules…" />
            ) : schedules.isError ? (
              <p role="alert">
                {schedules.error.message}
                <button onClick={() => void schedules.refetch()}>Retry</button>
              </p>
            ) : (
              <div className="rpt-schedule-grid">
                {schedules.data
                  ?.filter(
                    (s) =>
                      (!scheduleStatus || s.status === scheduleStatus) &&
                      `${s.title} ${packLabel(s.pack)}`
                        .toLowerCase()
                        .includes(scheduleSearch.toLowerCase().trim()),
                  )
                  .map((s) => (
                    <article className="rpt-card" key={s.id}>
                      <div className="rpt-toolbar">
                        <ReportStatus value={s.status} />
                        <strong>
                          {REPORT_FREQUENCIES.find((f) => f.id === s.frequency)?.name}
                        </strong>
                      </div>
                      <h3>{s.title}</h3>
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
                      {s.lastError && (
                        <p className="rpt-message rpt-message--warning">{s.lastError}</p>
                      )}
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
                              const { propertyId: _, ...body } = ReportScheduleSchema.strip().parse(
                                {
                                  ...s,
                                  status: 'active',
                                },
                              );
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
            {!schedules.isLoading &&
              !schedules.isError &&
              !!schedules.data?.length &&
              !schedules.data.some(
                (s) =>
                  (!scheduleStatus || s.status === scheduleStatus) &&
                  `${s.title} ${packLabel(s.pack)}`
                    .toLowerCase()
                    .includes(scheduleSearch.toLowerCase().trim()),
              ) && (
                <p className="rpt-empty">
                  No schedules match your search. Change the title or status filter.
                </p>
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
          </section>
          <details className="rpt-card rpt-calendar">
            <summary>
              <CalendarClock aria-hidden="true" />
              Calendar defaults<span>Six schedules, local delivery times</span>
            </summary>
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
          </details>
        </>
      )}
      {page === 'deliveries' && <DeliveryHistory propertyId={propertyId} />}
      {page === 'recipients' && (
        <>
          <div className="rpt-metrics" aria-label="Recipient summary">
            <section>
              <Users aria-hidden="true" />
              <span>Active recipients</span>
              <strong>
                {recipients.data?.recipients.filter((r) => !r.revokedAt).length ?? '—'}
              </strong>
              <small>With report access</small>
            </section>
            <section>
              <Mail aria-hidden="true" />
              <span>Verified email recipients</span>
              <strong>
                {recipients.data?.recipients.filter(
                  (r) => !r.revokedAt && r.emailVerifiedAt && r.emailEnabled && !r.suppressedReason,
                ).length ?? '—'}
              </strong>
              <small>Opted in and not suppressed</small>
            </section>
            <section>
              <ShieldCheck aria-hidden="true" />
              <span>Download security</span>
              <strong>Scoped access</strong>
              <small>Role and outlet permissions apply</small>
            </section>
          </div>
          <Recipients
            propertyId={propertyId}
            data={recipients.data}
            error={recipients.error}
            property={property}
            refresh={() => void recipients.refetch()}
          />
          <ReportStorage propertyId={propertyId} configured={meta.data?.storageConfigured} />
          <ReportPreferences request={api} />
          <aside className="rpt-guidance">
            <Mail aria-hidden="true" />
            <div>
              <h2>Manage your email connection</h2>
              <p>Provider credentials and sender verification now live in Notification Settings.</p>
              <a
                href="/notifications/email"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('notifications/email');
                }}
              >
                Open email settings
                <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </aside>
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
      <div className="rpt-metrics" aria-label="Deliveries on this page">
        <section>
          <CheckCircle2 aria-hidden="true" />
          <span>Confirmed delivered</span>
          <strong>{query.data?.items.filter((d) => d.status === 'delivered').length ?? '—'}</strong>
          <small>Current page · selected status</small>
        </section>
        <section>
          <Mail aria-hidden="true" />
          <span>Provider accepted</span>
          <strong>{query.data?.items.filter((d) => d.status === 'accepted').length ?? '—'}</strong>
          <small>Awaiting delivery confirmation</small>
        </section>
        <section>
          <Clock3 aria-hidden="true" />
          <span>In progress</span>
          <strong>
            {query.data?.items.filter((d) => ['pending', 'sending'].includes(d.status)).length ??
              '—'}
          </strong>
          <small>Queued or sending</small>
        </section>
        <section>
          <PauseCircle aria-hidden="true" />
          <span>Needs attention</span>
          <strong>
            {query.data?.items.filter((d) =>
              ['failed', 'unknown', 'bounced', 'complained'].includes(d.status),
            ).length ?? '—'}
          </strong>
          <small>Review before retrying</small>
        </section>
      </div>
      <section className="rpt-card rpt-delivery-card">
        <div className="rpt-toolbar">
          <div>
            <h2>Notification activity</h2>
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
        {query.isError && (
          <button onClick={() => void query.refetch()}>Retry loading history</button>
        )}
        <Message error={retry.error} />
        {query.isLoading ? (
          <LoadingSkeleton label="Loading delivery history…" />
        ) : (
          <div
            className="rpt-table-scroll"
            role="region"
            aria-label="Report delivery history"
            tabIndex={0}
          >
            <table className="rpt-responsive-table">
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
                    <td data-label="Channel">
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
                    <td data-label="Status">
                      <ReportStatus value={d.status} />
                      {d.lastError && <small>{d.lastError}</small>}
                    </td>
                    <td data-label="Attempts">{d.attempts}</td>
                    <td data-label="Last update">{reportDate(d.deliveredAt ?? d.createdAt)}</td>
                    <td data-label="Actions">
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
      </section>
    </>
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
  const self = useMutation({
    mutationFn: () =>
      api(`${endpoint}/properties/${propertyId}/recipients/self`, { method: 'POST' }),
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
          <button disabled={self.isPending} onClick={() => self.mutate()}>
            Add my owner account
          </button>
          <button className="rpt-primary" disabled={!data} onClick={() => setEditor('new')}>
            Add recipient
          </button>
        </div>
      </div>
      <Message error={error} />
      <Message error={action.error} />
      <Message error={self.error} />
      {!data && !error && <LoadingSkeleton label="Loading recipients…" />}
      <div className="rpt-table-scroll" role="region" aria-label="Report recipients" tabIndex={0}>
        <table className="rpt-responsive-table">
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
                <td data-label="Report access">
                  {r.packs.map(packLabel).join(', ')}
                  <small>
                    {r.outletIds.length
                      ? `${r.outletIds.length} selected outlets`
                      : 'Property-wide'}
                  </small>
                </td>
                <td data-label="Notifications">
                  {r.inAppEnabled ? 'In-app enabled' : 'In-app disabled'}
                  <small>
                    {r.emailEnabled ? 'Email enabled' : 'Email disabled'} ·{' '}
                    {r.emailVerifiedAt ? 'Verified' : 'Not verified'}
                  </small>
                  {r.suppressedReason && <small>Suppressed: {r.suppressedReason}</small>}
                </td>
                <td data-label="Actions">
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
        {data && !data.recipients.length && !error && (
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

function ReportStorage({ propertyId, configured }: { propertyId: string; configured?: boolean }) {
  const probe = useMutation({
    mutationFn: () =>
      api<{ message?: string }>(`${endpoint}/properties/${propertyId}/storage/test`, {
        method: 'POST',
      }),
  });
  return (
    <section className="rpt-card rpt-storage">
      <div className="rpt-toolbar">
        <div>
          <h2>
            <ShieldCheck aria-hidden="true" />
            Private report storage
          </h2>
          <p>Encrypted files are available only through authorized report downloads.</p>
        </div>
        <ReportStatus
          value={
            configured === undefined ? 'checking' : configured ? 'configured' : 'not configured'
          }
        />
      </div>
      <button disabled={probe.isPending || !propertyId} onClick={() => probe.mutate()}>
        {probe.isPending ? 'Testing…' : 'Test private storage'}
      </button>
      <Message error={probe.error} />
      {probe.isSuccess && (
        <p role="status" className="rpt-message">
          {probe.data?.message ?? 'Private storage connection verified.'}
        </p>
      )}
    </section>
  );
}
