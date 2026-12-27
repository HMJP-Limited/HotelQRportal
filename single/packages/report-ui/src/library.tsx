import { ReasonField } from './reason-field.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import {
  CheckCircle2,
  Clock3,
  AlertCircle,
  FileText,
  SlidersHorizontal,
  Bookmark,
  Search,
  Plus,
  ArrowUpRight,
  Bell,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  REPORT_PACKS,
  REPORT_FREQUENCIES,
  type ReportRunView,
  type ReportInboxData,
} from '@hotelqr/contracts';
import { ReportPreview, ReportStatus, packLabel, reportDate, type ReportRequest } from './index.js';
const defaultFilters = {
  search: '',
  pack: '',
  status: '',
  from: '',
  to: '',
  currency: '',
  frequency: '',
  outletId: '',
};
function ReportDrawer({
  children,
  close,
  busy,
}: {
  children: ReactNode;
  close: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.showModal();
    return () => {
      ref.current?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="rpt-detail rpt-detail--drawer"
      aria-label="Selected report"
      aria-busy={busy}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      {children}
    </dialog>
  );
}
export function ReportLibrary({
  request,
  download,
  propertyId,
  staff = false,
  onGenerate,
  outlets = [],
  savedViewKey,
}: {
  request: ReportRequest;
  download: (path: string, name: string) => Promise<void>;
  propertyId?: string;
  staff?: boolean;
  onGenerate?: () => void;
  savedViewKey?: string;
  outlets?: Array<{ id: string; nameI18n: Record<string, string> }>;
}) {
  const client = useQueryClient();
  const [limit, setLimit] = useState('20');
  const [filters, updateFilters] = useState(defaultFilters);
  const [cursor, setCursor] = useState<string | undefined>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  function setFilters(next: typeof filters) {
    updateFilters(next);
    setCursor(undefined);
    setHistory([]);
  }
  const [selected, setSelected] = useState(
    () => new URLSearchParams(window.location.search).get('report') ?? '',
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedViews, setSavedViews] = useState<Array<{ name: string; filters: typeof filters }>>(
    [],
  );
  const [viewName, setViewName] = useState(''),
    [selectedView, setSelectedView] = useState('');
  const storageKey = `hotelqr.report-views.${savedViewKey ?? 'anonymous'}.${propertyId ?? 'all'}`;
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as unknown;
      setSavedViews(
        Array.isArray(raw)
          ? raw
              .filter((v): v is { name: string; filters: typeof filters } =>
                Boolean(
                  v &&
                  typeof v === 'object' &&
                  typeof v.name === 'string' &&
                  v.name.length <= 50 &&
                  v.filters &&
                  Object.keys(filters).every(
                    (k) => typeof v.filters[k] === 'string' && v.filters[k].length <= 120,
                  ),
                ),
              )
              .slice(0, 10)
          : [],
      );
    } catch {
      setSavedViews([]);
    }
    setSelectedView('');
  }, [storageKey]);
  const persistViews = (views: typeof savedViews) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(views));
      setSavedViews(views);
      return true;
    } catch {
      setError('This browser could not save the view. Your report filters are still available.');
      return false;
    }
  };
  useEffect(() => {
    setCursor(undefined);
    setHistory([]);
  }, [propertyId]);
  const invalidDates = !!filters.from && !!filters.to && filters.from > filters.to;
  const hasFilters = Object.values(filters).some(Boolean);
  const params = new URLSearchParams({
    ...Object.fromEntries(
      Object.entries(filters).filter(([key, v]) => v && (key !== 'currency' || v.length === 3)),
    ),
    ...(propertyId ? { propertyId } : {}),
    ...(cursor ? { cursor } : {}),
    limit,
  });
  const list = useQuery({
    queryKey: ['report-library', staff, propertyId, filters, cursor, limit, savedViewKey],
    queryFn: () =>
      request<{ items: ReportRunView[]; nextCursor: string | null }>(
        `/api/v1/reports/${staff ? 'my' : 'runs'}?${params}`,
      ),
    enabled: !invalidDates,
    refetchInterval: 15_000,
  });
  const detail = useQuery({
    queryKey: ['report-detail', selected, savedViewKey],
    queryFn: () => request<ReportRunView>(`/api/v1/reports/runs/${selected}`),
    enabled: !!selected,
    refetchInterval: (q) =>
      ['queued', 'processing'].includes(q.state.data?.status ?? '') ? 5000 : false,
  });
  const act = async (path: string, body?: unknown, method = 'POST') => {
    setBusy(true);
    setError('');
    try {
      await request(path, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ['report-library'] }),
        client.invalidateQueries({ queryKey: ['report-detail'] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The report action failed.');
    } finally {
      setBusy(false);
    }
  };
  const run = detail.data;
  const items = list.data?.items ?? [];
  return (
    <section className="rpt-library" aria-label={staff ? 'Report library' : undefined}>
      {!staff && (
        <div className="rpt-toolbar">
          <div>
            <h2>{staff ? 'Shared with you' : 'Available reports'}</h2>
            <p>Review a report, check its status and choose a download format.</p>
          </div>
          {onGenerate && (
            <button className="rpt-primary" onClick={onGenerate}>
              <Plus aria-hidden="true" />
              Generate a report
            </button>
          )}
        </div>
      )}
      {!staff && (
        <div className="rpt-metrics" data-staff-widgets="" aria-label="Reports on this page">
          <section>
            <FileText aria-hidden="true" />
            <span>Reports shown</span>
            <strong>{list.data?.items.length ?? '—'}</strong>
            <small>Current page · filtered results</small>
          </section>
          <section>
            <CheckCircle2 aria-hidden="true" />
            <span>Ready to download</span>
            <strong>{list.data?.items.filter((r) => r.status === 'ready').length ?? '—'}</strong>
            <small>Open a report to choose a format</small>
          </section>
          <section>
            <Clock3 aria-hidden="true" />
            <span>In progress</span>
            <strong>
              {list.data?.items.filter((r) => ['queued', 'processing'].includes(r.status)).length ??
                '—'}
            </strong>
            <small>Updates automatically</small>
          </section>
          <section>
            <AlertCircle aria-hidden="true" />
            <span>Needs review</span>
            <strong>
              {list.data?.items.filter(
                (r) =>
                  r.status === 'failed' || (r.status === 'ready' && r.quality === 'preliminary'),
              ).length ?? '—'}
            </strong>
            <small>Failed or preliminary reports</small>
          </section>
        </div>
      )}
      {staff && (
        <div className="rpt-frequencies" aria-label="Report frequency" role="group">
          {[
            { id: '', name: 'All frequencies' },
            ...REPORT_FREQUENCIES.slice(0, 3),
            { id: 'on_demand', name: 'On demand' },
          ].map((f) => (
            <button
              key={f.id}
              aria-pressed={filters.frequency === f.id}
              onClick={() => setFilters({ ...filters, frequency: f.id })}
            >
              {f.name}
            </button>
          ))}
          {savedViews.length > 0 && (
            <select
              aria-label="Apply saved view"
              value={
                savedViews.find((v) => JSON.stringify(v.filters) === JSON.stringify(filters))
                  ?.name ?? ''
              }
              onChange={(e) => {
                const view = savedViews.find((v) => v.name === e.target.value);
                setSelectedView(view?.name ?? '');
                setFilters(view ? { ...view.filters } : defaultFilters);
              }}
            >
              <option value="">Saved filters</option>
              {savedViews.map((v) => (
                <option key={v.name}>{v.name}</option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="rpt-controls">
        <form className="rpt-filters" onSubmit={(e) => e.preventDefault()}>
          <label>
            <span>
              <Search aria-hidden="true" />
              Search reports
            </span>
            <input
              type="search"
              placeholder="Search by report title…"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              maxLength={120}
            />
          </label>
          <label>
            Report pack
            <select
              value={filters.pack}
              onChange={(e) => setFilters({ ...filters, pack: e.target.value })}
            >
              <option value="">All packs</option>
              {REPORT_PACKS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {!staff && (
            <label>
              Status
              <select
                value={filters.status}
                onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              >
                <option value="">All statuses</option>
                {['queued', 'processing', 'ready', 'failed', 'cancelled', 'expired'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          <details className="rpt-advanced">
            <summary>
              <SlidersHorizontal aria-hidden="true" />
              More filters
              {!staff && <span>Dates, frequency, outlets & currency</span>}
            </summary>
            <div className="rpt-advanced-grid">
              {' '}
              <label>
                Frequency
                <select
                  value={filters.frequency}
                  onChange={(e) => setFilters({ ...filters, frequency: e.target.value })}
                >
                  <option value="">All schedules and on demand</option>
                  <option value="on_demand">On demand</option>
                  {REPORT_FREQUENCIES.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              {outlets.length > 0 && (
                <label>
                  Outlet
                  <select
                    value={filters.outletId}
                    onChange={(e) => setFilters({ ...filters, outletId: e.target.value })}
                  >
                    <option value="">All outlet scopes</option>
                    {outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.nameI18n.en ?? Object.values(o.nameI18n)[0]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                From
                <input
                  type="date"
                  value={filters.from}
                  onChange={(e) => setFilters({ ...filters, from: e.target.value })}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={filters.to}
                  onChange={(e) => setFilters({ ...filters, to: e.target.value })}
                />
              </label>
              <label>
                Currency
                <input
                  placeholder="All currencies"
                  maxLength={3}
                  pattern="[A-Z]{3}"
                  value={filters.currency}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      currency: e.target.value.toUpperCase().replace(/[^A-Z]/g, ''),
                    })
                  }
                />
              </label>
            </div>
          </details>{' '}
          {(hasFilters || !staff) && (
            <button
              type="button"
              onClick={() => {
                setFilters(defaultFilters);
                setSelectedView('');
              }}
            >
              Clear filters
            </button>
          )}
        </form>
        {savedViewKey && (
          <details className="rpt-view-manager">
            <summary>
              <Bookmark aria-hidden="true" />
              Saved views
              {!staff && <span>Keep your frequently used filters</span>}
            </summary>
            <div className="rpt-saved-views">
              <label>
                Saved view on this browser
                <select
                  value={selectedView}
                  onChange={(e) => {
                    const view = savedViews.find((v) => v.name === e.target.value);
                    setSelectedView(e.target.value);
                    if (view) setFilters({ ...view.filters });
                  }}
                >
                  <option value="">Choose a saved view</option>
                  {savedViews.map((v) => (
                    <option key={v.name}>{v.name}</option>
                  ))}
                </select>
              </label>
              <label>
                New view name
                <input
                  value={viewName}
                  maxLength={50}
                  onChange={(e) => setViewName(e.target.value)}
                  placeholder="e.g. Monthly finance"
                />
              </label>
              <button
                type="button"
                disabled={
                  !viewName.trim() ||
                  (savedViews.length >= 10 && !savedViews.some((v) => v.name === viewName.trim()))
                }
                onClick={() => {
                  const name = viewName.trim();
                  if (
                    persistViews([
                      ...savedViews.filter((v) => v.name !== name),
                      { name, filters: { ...filters } },
                    ])
                  ) {
                    setSelectedView(name);
                    setViewName('');
                  }
                }}
              >
                Save current view
              </button>
              <button
                type="button"
                disabled={!selectedView}
                onClick={() => {
                  if (persistViews(savedViews.filter((v) => v.name !== selectedView)))
                    setSelectedView('');
                }}
              >
                Delete selected view
              </button>
            </div>
          </details>
        )}
      </div>
      {staff && hasFilters && (
        <div className="rpt-chips" role="group" aria-label="Applied filters">
          {Object.entries(filters)
            .filter(([, v]) => v)
            .map(([key, value]) => {
              const outlet = outlets.find((o) => o.id === value);
              const label =
                key === 'outletId'
                  ? (outlet?.nameI18n.en ?? 'Outlet')
                  : key === 'pack'
                    ? packLabel(value)
                    : key === 'from'
                      ? 'From ' + value
                      : key === 'to'
                        ? 'To ' + value
                        : value.replaceAll('_', ' ');
              return (
                <button
                  type="button"
                  key={key}
                  aria-label={'Remove ' + key + ' filter'}
                  onClick={() => {
                    setFilters({ ...filters, [key]: '' });
                    setSelectedView('');
                  }}
                >
                  {label}
                  <X aria-hidden="true" />
                </button>
              );
            })}
        </div>
      )}
      {staff && (
        <div className="rpt-results-heading">
          <div>
            <h2>Shared reports</h2>
            {!invalidDates && list.data && (
              <p role="status">
                {items.length} {items.length === 1 ? 'report' : 'reports'} on this page
                {items.some((item) => item.quality === 'preliminary') &&
                  ` · ${items.filter((item) => item.quality === 'preliminary').length} preliminary`}
              </p>
            )}
          </div>
          <label className="rpt-page-size">
            Per page
            <select
              value={limit}
              onChange={(e) => {
                setLimit(e.target.value);
                setHistory([]);
                setCursor(undefined);
              }}
            >
              {[10, 20, 50].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={list.isFetching || invalidDates}
            onClick={() => void list.refetch()}
          >
            <RefreshCw aria-hidden="true" /> Refresh
          </button>
        </div>
      )}
      {invalidDates && (
        <p role="alert" className="rpt-message rpt-message--error">
          Choose an end date on or after the start date.
        </p>
      )}
      {!invalidDates && list.isError && (
        <p role="alert" className="rpt-message rpt-message--error">
          {list.error.message}
          <button onClick={() => void list.refetch()}>Retry</button>
        </p>
      )}
      {error && !selected && (
        <p role="alert" className="rpt-message rpt-message--error">
          {error}
        </p>
      )}
      {!invalidDates &&
        (list.isLoading ? (
          <LoadingSkeleton label="Loading reports…" />
        ) : staff && !items.length ? (
          !list.isError && (
            <div className="rpt-library-empty">
              <FileText aria-hidden="true" />
              <h3>
                {hasFilters
                  ? 'No reports match these filters'
                  : history.length
                    ? 'No reports on this page'
                    : 'No shared reports yet'}
              </h3>
              <p>
                {list.data?.nextCursor
                  ? 'Check the next page for more shared reports.'
                  : hasFilters
                    ? 'Try a different report title, pack or date range.'
                    : 'Shared reports appear here when they are ready. Check your notification settings for delivery options.'}
              </p>
              {!hasFilters && !list.data?.nextCursor && (
                <button
                  type="button"
                  onClick={() => {
                    const prefs = document.getElementById('report-notifications');
                    if (prefs instanceof HTMLDetailsElement) {
                      prefs.open = true;
                      prefs.scrollIntoView({ block: 'center' });
                      prefs.querySelector('summary')?.focus();
                    }
                  }}
                >
                  <Bell />
                  Manage alerts
                </button>
              )}
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setFilters(defaultFilters);
                    setSelectedView('');
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          )
        ) : (
          <div
            className="rpt-table-scroll"
            role="region"
            aria-label="Available reports"
            tabIndex={0}
          >
            <table className="rpt-responsive-table">
              <caption className="rpt-sr-only">Available reports</caption>
              <thead>
                <tr>
                  <th scope="col">Report</th>
                  <th scope="col">Period</th>
                  <th scope="col">Status</th>
                  <th scope="col">Generated</th>
                  <th scope="col">Open</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      <div className={staff ? 'rpt-report-name' : undefined}>
                        {staff && (
                          <span className="rpt-report-icon">
                            <FileText aria-hidden="true" />
                          </span>
                        )}
                        <div>
                          {r.title}
                          <small>
                            {packLabel(r.pack)} · v{r.revision}
                            {staff &&
                              ' · ' +
                                (REPORT_FREQUENCIES.find((f) => f.id === r.frequency)?.name ??
                                  'On demand')}
                          </small>
                        </div>
                      </div>
                    </th>
                    <td data-label="Period">
                      {r.localFrom === r.localTo ? r.localFrom : `${r.localFrom} – ${r.localTo}`}
                      <small>{r.timeZone}</small>
                    </td>
                    <td data-label="Status">
                      <div className="rpt-report-statuses">
                        <ReportStatus
                          value={
                            r.status === 'ready' && new Date(r.expiresAt) <= new Date()
                              ? 'expired'
                              : r.status
                          }
                        />
                        {r.status === 'ready' && <ReportStatus value={r.quality} />}
                      </div>
                    </td>
                    <td data-label="Generated">
                      {reportDate(r.generatedAt)}
                      {staff && r.status === 'ready' && (
                        <small>
                          {new Date(r.expiresAt) <= new Date() ? 'Expired' : 'Expires'}{' '}
                          {reportDate(r.expiresAt)}
                        </small>
                      )}
                    </td>
                    <td data-label="Actions">
                      <button
                        onClick={() => {
                          setSelected(r.id);
                          setError('');
                        }}
                        aria-label={`Open ${r.title}, version ${r.revision}`}
                      >
                        View report
                        <ArrowUpRight aria-hidden="true" />
                      </button>
                      {staff && r.status === 'ready' && new Date(r.expiresAt) > new Date() && (
                        <small className="rpt-kinds">{r.formats.join(' · ').toUpperCase()}</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!list.data?.items.length && !list.isError && (
              <p className="rpt-empty">
                {staff
                  ? 'No reports have been shared with your account for these filters.'
                  : 'No reports match these filters. Generate a report or create a schedule to get started.'}
              </p>
            )}
          </div>
        ))}
      {!invalidDates && (!staff || history.length > 0 || list.data?.nextCursor) && (
        <nav className="rpt-pagination" aria-label="Report pages">
          <button
            disabled={!history.length || list.isFetching}
            onClick={() => {
              setCursor(history.at(-1));
              setHistory((v) => v.slice(0, -1));
            }}
          >
            {staff && <ChevronLeft aria-hidden="true" />} Previous
          </button>
          <span>Page {history.length + 1}</span>
          <button
            disabled={!list.data?.nextCursor || list.isFetching}
            onClick={() => {
              setHistory((v) => [...v, cursor]);
              setCursor(list.data!.nextCursor!);
            }}
          >
            Next {staff && <ChevronRight aria-hidden="true" />}
          </button>
        </nav>
      )}
      {selected && (
        <ReportDrawer busy={busy} close={() => setSelected('')}>
          {error && (
            <p role="alert" className="rpt-message rpt-message--error">
              {error}
            </p>
          )}
          <div className="rpt-toolbar">
            <h2>Report details</h2>
            <button disabled={busy} onClick={() => setSelected('')}>
              {staff && <X aria-hidden="true" />} Close details
            </button>
          </div>
          {detail.isLoading ? (
            <LoadingSkeleton label="Loading report…" />
          ) : detail.isError ? (
            <p role="alert">
              {detail.error.message}
              <button onClick={() => void detail.refetch()}>Retry</button>
            </p>
          ) : run ? (
            <>
              <ReportPreview
                run={run}
                busy={busy}
                download={(format, dataset) => {
                  setBusy(true);
                  setError('');
                  void download(
                    `/api/v1/reports/runs/${run.id}/download/${format}${dataset ? '?dataset=' + encodeURIComponent(dataset) : ''}`,
                    `hotelqr-${run.pack}-${run.localFrom}-v${run.revision}.${format}`,
                  )
                    .catch((e) => setError(e instanceof Error ? e.message : 'Download failed.'))
                    .finally(() => setBusy(false));
                }}
              />
              {!staff && (
                <div className="rpt-actions">
                  {run.status === 'failed' && (
                    <button
                      disabled={busy}
                      onClick={() => void act(`/api/v1/reports/runs/${run.id}/retry`)}
                    >
                      Retry generation
                    </button>
                  )}
                  {['queued', 'processing'].includes(run.status) && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Cancel generation and pending notifications for this report?',
                          )
                        )
                          void act(`/api/v1/reports/runs/${run.id}/cancel`);
                      }}
                    >
                      Cancel report
                    </button>
                  )}
                  {run.status !== 'expired' && (
                    <form
                      key={run.id + String(run.hold)}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const reason = String(new FormData(form).get('reason') ?? '').trim();
                        if (reason.length < 8) return;
                        const submitter = (e.nativeEvent as SubmitEvent).submitter;
                        if (submitter?.getAttribute('value') === 'hold')
                          void act(
                            `/api/v1/reports/runs/${run.id}/hold`,
                            { hold: !run.hold, reason },
                            'PATCH',
                          );
                        else if (submitter?.getAttribute('value') === 'correct')
                          void act(`/api/v1/reports/runs/${run.id}/regenerate`, { reason });
                      }}
                    >
                      <label>
                        Reason for correction or retention change
                        <ReasonField
                          category="review"
                          minLength={8}
                          name="reason"
                          required
                          disabled={busy}
                        />
                      </label>
                      {['ready', 'failed'].includes(run.status) && (
                        <button type="submit" value="correct" disabled={busy}>
                          Generate corrected version
                        </button>
                      )}
                      <button type="submit" value="hold" disabled={busy}>
                        {run.hold ? 'Release retention hold' : 'Place retention hold'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          ) : null}
        </ReportDrawer>
      )}
    </section>
  );
}
export function ReportPreferences({ request, id }: { request: ReportRequest; id?: string }) {
  const client = useQueryClient();
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const inbox = useQuery({
    queryKey: ['report-inbox'],
    queryFn: () => request<ReportInboxData>('/api/v1/reports/inbox'),
  });
  const act = async (path: string, body?: unknown, method = 'POST') => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      setNotice('Report notification settings updated.');
      await client.invalidateQueries({ queryKey: ['report-inbox'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update report notifications.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rpt-preferences" id={id}>
      <summary>
        <Bell aria-hidden="true" /> Report notifications
      </summary>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {inbox.isError && (
        <p role="alert">
          Notification preferences could not load.
          <button onClick={() => void inbox.refetch()}>Retry</button>
        </p>
      )}
      {inbox.isPending && <p role="status">Loading report notification preferences…</p>}
      {inbox.data?.recipients.map((r) => (
        <section key={r.id}>
          <h3>Delivery preferences</h3>
          <p>
            Email: {r.verifiedEmail ?? 'Not verified'}{' '}
            {r.suppressedReason ? `· Suppressed: ${r.suppressedReason}` : ''}
          </p>
          <label className="rpt-check">
            <input
              type="checkbox"
              checked={r.inAppEnabled}
              disabled={busy}
              onChange={(e) =>
                void act(
                  `/api/v1/reports/recipients/${r.id}/preferences`,
                  { emailEnabled: r.emailEnabled, inAppEnabled: e.target.checked },
                  'PATCH',
                )
              }
            />
            In-app notifications
          </label>
          <label className="rpt-check">
            <input
              type="checkbox"
              checked={r.emailEnabled}
              disabled={busy}
              onChange={(e) =>
                void act(
                  `/api/v1/reports/recipients/${r.id}/preferences`,
                  { emailEnabled: e.target.checked, inAppEnabled: r.inAppEnabled },
                  'PATCH',
                )
              }
            />
            Email notifications
          </label>
          <button
            disabled={busy}
            onClick={() => void act(`/api/v1/reports/recipients/${r.id}/verification`)}
          >
            Send email verification code
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const code = String(new FormData(e.currentTarget).get('code') ?? '');
              void act(`/api/v1/reports/recipients/${r.id}/verify`, { code });
            }}
          >
            <label>
              Eight-digit code
              <input
                name="code"
                required
                pattern="[0-9]{8}"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
              />
            </label>
            <button disabled={busy}>Verify my email</button>
          </form>
        </section>
      ))}
      {inbox.data && !inbox.data.recipients.length && (
        <p>No report permissions have been assigned to your account.</p>
      )}
    </details>
  );
}
