import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, FileBarChart2, X } from 'lucide-react';
import { REPORT_PACKS, type ReportRunView, type ReportInboxData } from '@hotelqr/contracts';
import './reports.css';
export type ReportRequest = <T>(path: string, init?: RequestInit) => Promise<T>;
export function reportDate(value: string | null) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not recorded'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
export const packLabel = (value: string) =>
  REPORT_PACKS.find((pack) => pack.id === value)?.name ?? value;
export function reportMoney(value: unknown, currency: string) {
  try {
    const amount = BigInt(String(value));
    const digits =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    const unit = 10n ** BigInt(digits),
      positive = amount < 0n ? -amount : amount;
    return `${currency} ${amount < 0n ? '-' : ''}${(positive / unit).toLocaleString('en')}${digits ? '.' + String(positive % unit).padStart(digits, '0') : ''}`;
  } catch {
    return String(value ?? 'Not recorded');
  }
}
export function ReportStatus({ value }: { value: string }) {
  return (
    <span className={`rpt-status rpt-status--${value.replaceAll('_', '-')}`}>
      {value.replaceAll('_', ' ')}
    </span>
  );
}
export function ReportPreview({
  run,
  download,
  busy = false,
}: {
  run: ReportRunView;
  download: (format: string, dataset?: string) => void;
  busy?: boolean;
}) {
  const downloadable = run.status === 'ready' && new Date(run.expiresAt) > new Date();
  return (
    <div className="rpt-preview">
      <div className="rpt-preview-meta">
        <span>{packLabel(run.pack)}</span>
        <ReportStatus value={run.status === 'ready' && !downloadable ? 'expired' : run.status} />
        <ReportStatus value={run.quality} />
        <strong>Version {run.revision}</strong>
      </div>
      <h2>{run.title}</h2>
      <p>
        {run.localFrom} to {run.localTo} · {run.timeZone}
      </p>
      <p>
        Generated {reportDate(run.generatedAt)} · Files expire {reportDate(run.expiresAt)}
        {run.hold ? ' · Retention hold' : ''}
      </p>
      <p>Scope: {run.preview?.scope.outletNames.join(', ') || 'Property-wide'}</p>
      {run.error && (
        <p className="rpt-message rpt-message--error" role="alert">
          {run.error}
        </p>
      )}
      {run.warnings.length > 0 && (
        <section className="rpt-message rpt-message--warning">
          <h3>Data quality</h3>
          <ul>
            {run.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="rpt-downloads" aria-label="Download report formats">
        {run.formats.map((format) => (
          <button
            type="button"
            key={format}
            disabled={busy || !downloadable}
            onClick={() => download(format)}
          >
            <Download aria-hidden="true" />
            {format.toUpperCase()}
          </button>
        ))}
      </div>
      {run.preview?.summary.length ? (
        <div className="rpt-summary" data-staff-widgets="">
          {run.preview.summary.map((item, i) => (
            <section key={i}>
              <span>{item.label.replace(' (minor units)', '')}</span>
              <strong>{item.currency ? reportMoney(item.value, item.currency) : item.value}</strong>
            </section>
          ))}
        </div>
      ) : null}
      {run.preview?.tables.map((table) => (
        <section className="rpt-dataset" key={table.id}>
          <header>
            <div>
              <h3>{table.title}</h3>
              {table.note && <p>{table.note}</p>}
            </div>
            {run.formats.includes('csv') && (
              <button
                type="button"
                disabled={busy || !downloadable}
                onClick={() => download('csv', table.id)}
              >
                Dataset CSV
              </button>
            )}
          </header>
          <div className="rpt-table-scroll" role="region" tabIndex={0} aria-label={table.title}>
            <table>
              <caption className="rpt-sr-only">{table.title}</caption>
              <thead>
                <tr>
                  {table.columns.map((c) => (
                    <th key={c.key} scope="col">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={i}>
                    {table.columns.map((c) => (
                      <td key={c.key}>
                        {row[c.key] === null || row[c.key] === undefined
                          ? 'Not recorded'
                          : c.type === 'minor'
                            ? reportMoney(
                                row[c.key],
                                String(row[c.currencyKey ?? 'currency'] ?? ''),
                              )
                            : String(row[c.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!table.rows.length && (
            <p className="rpt-empty">No activity recorded for this dataset.</p>
          )}
          <p className="rpt-footnote">
            Preview shows up to 30 rows. Downloads contain the complete dataset.
          </p>
        </section>
      ))}
      {run.preview && (
        <details className="rpt-definitions">
          <summary>Definitions and provenance</summary>
          <ul>
            {run.preview.definitions.map((def) => (
              <li key={def}>{def}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
export function ReportInbox({
  request,
  hrefBase,
  inline = false,
}: {
  request: ReportRequest;
  hrefBase: string;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null),
    root = useRef<HTMLDivElement>(null);
  const id = useId();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['report-inbox'],
    queryFn: () => request<ReportInboxData>('/api/v1/reports/inbox'),
    refetchInterval: 30_000,
    retry: 1,
  });
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    root.current?.querySelector<HTMLElement>('.rpt-inbox-panel button,.rpt-inbox-panel a')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const count = query.data?.unread ?? 0;
  return (
    <div
      className={inline ? 'rpt-inbox rpt-inbox--inline' : 'rpt-inbox'}
      ref={root}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node))
          setOpen(false);
      }}
    >
      <button
        ref={trigger}
        className="rpt-inbox-trigger"
        type="button"
        aria-label={`Report notifications${count ? `, ${count} unread` : ''}`}
        title="Report notifications"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={id}
        onClick={() => {
          setOpen((v) => !v);
          setError('');
        }}
      >
        <FileBarChart2 aria-hidden="true" />
        {inline && <span>Report notifications</span>}
        {count > 0 && (
          <span className="rpt-inbox-count">
            {count}
            {query.data?.capped ? '+' : ''}
          </span>
        )}
      </button>
      {open && (
        <section
          id={id}
          role="dialog"
          aria-label="Report notifications"
          className="rpt-inbox-panel"
        >
          <header>
            <div>
              <strong>Report notifications</strong>
              <small>{query.isError ? 'Updates unavailable' : `${count} unread`}</small>
            </div>
            <button
              aria-label="Close report notifications"
              type="button"
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <X aria-hidden="true" />
            </button>
          </header>
          {(query.isError || error) && (
            <p className="rpt-message rpt-message--error" role="alert">
              {error || 'Report notifications could not load.'}
              <button type="button" onClick={() => void query.refetch()}>
                Retry
              </button>
            </p>
          )}
          {query.isLoading ? (
            <LoadingSkeleton label="Loading report notifications…" />
          ) : query.data?.items.length ? (
            <>
              <button
                className="rpt-mark-read"
                type="button"
                onClick={async () => {
                  try {
                    await request('/api/v1/reports/inbox/read', { method: 'POST' });
                    await client.invalidateQueries({ queryKey: ['report-inbox'] });
                  } catch {
                    setError('Notifications could not be marked as read.');
                  }
                }}
              >
                <Check aria-hidden="true" />
                Mark all as read
              </button>
              <ul>
                {query.data.items.map((item) => (
                  <li key={item.id}>
                    <a
                      className={item.readAt ? '' : 'is-unread'}
                      href={`${hrefBase}?report=${item.runId}`}
                      onClick={() => {
                        void request(`/api/v1/reports/inbox/${item.id}/read`, {
                          method: 'POST',
                        }).catch(() => undefined);
                        setOpen(false);
                      }}
                    >
                      <strong>{item.title}</strong>
                      <span>{item.body}</span>
                      <small>{reportDate(item.createdAt)}</small>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ) : !query.isError ? (
            <p className="rpt-empty">
              No report notifications yet. Scheduled and shared reports will appear here.
            </p>
          ) : null}
          <footer>
            <a href={hrefBase}>Open reports</a>
          </footer>
        </section>
      )}
    </div>
  );
}
export { ReportLibrary, ReportPreferences } from './library.js';
export { OwnerOrders, OwnerRequest } from './owner-orders.js';
export { executivePages, executiveLabels, type ExecutivePage } from './executive-report.js';
export { DistributionReport, type DistributionRow } from './distribution-report.js';
export { ReasonField } from './reason-field.js';
export { EndShift } from './end-shift.js';
