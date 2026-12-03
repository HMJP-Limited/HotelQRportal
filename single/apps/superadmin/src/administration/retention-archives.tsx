import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowRight, Check, FileArchive, RefreshCw } from 'lucide-react';
import { DEFAULT_RETENTION_POLICY } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { useWorkspace } from './context.js';
import { AdminDialog } from './dialog.js';
import { PolicyCard } from './policy-ui.js';
import type { FinancialArchive } from './types.js';
function date(value: string | undefined) {
  return value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(value),
      )
    : 'Not recorded';
}
function bytes(value: number) {
  return value < 1024
    ? `${value} B`
    : value < 1024 * 1024
      ? `${(value / 1024).toFixed(1)} KB`
      : `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
export function FinancialArchives({
  policyDirty,
  policyBusy,
}: {
  policyDirty: boolean;
  policyBusy: boolean;
}) {
  const { currentProperty, propertyId, financialArchives } = useWorkspace();
  const client = useQueryClient();
  const previousYear = new Date().getUTCFullYear() - 1;
  const [create, setCreate] = useState(false);
  const [year, setYear] = useState(previousYear);
  const [detail, setDetail] = useState<FinancialArchive | null>(null);
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState('');
  const submitRef = useRef(false);
  const mutation = useMutation({
    mutationFn: (calendarYear: number) =>
      ownerApi<FinancialArchive>(
        `/api/v1/admin/properties/${propertyId}/financial-archives/${calendarYear}`,
        { method: 'POST' },
      ),
    onSuccess: async (result) => {
      client.setQueryData<FinancialArchive[]>(['admin-financial-archives', propertyId], (old) =>
        [
          ...(old ?? []).filter(
            (entry) => entry.id !== result.id && entry.calendarYear !== result.calendarYear,
          ),
          result,
        ].sort((a, b) => b.calendarYear - a.calendarYear),
      );
      setNotice(`Financial archive for ${result.calendarYear} is available.`);
      setCreate(false);
      setPage(0);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin-financial-archives', propertyId] }),
        client.invalidateQueries({ queryKey: ['owner-overview'] }),
      ]);
    },
  });
  const list = [...(financialArchives.data ?? [])].sort((a, b) => b.calendarYear - a.calendarYear);
  const pages = Math.max(1, Math.ceil(list.length / 6));
  const currentPage = Math.min(page, pages - 1);
  const existing = list.find((entry) => entry.calendarYear === year);
  useEffect(() => {
    const protect = (event: Event) => {
      if (submitRef.current) event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (submitRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('hotelqr:before-admin-navigation', protect);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('hotelqr:before-admin-navigation', protect);
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
  async function archive() {
    if (
      submitRef.current ||
      mutation.isPending ||
      existing ||
      policyDirty ||
      policyBusy ||
      !financialArchives.data ||
      financialArchives.isError
    )
      return;
    submitRef.current = true;
    try {
      await mutation.mutateAsync(year);
    } catch {
      /* Keep the dialog and its selected year for retry. */
    } finally {
      submitRef.current = false;
    }
  }
  return (
    <section className="retention-archives" aria-label="Annual financial archives">
      <PolicyCard
        title="Annual financial archives"
        description="Completed UTC calendar years, stored separately from your live records."
        icon={Archive}
        actions={
          <button
            type="button"
            disabled={
              policyDirty ||
              policyBusy ||
              mutation.isPending ||
              !financialArchives.data ||
              financialArchives.isError
            }
            onClick={() => {
              setYear(previousYear);
              mutation.reset();
              setCreate(true);
            }}
          >
            <FileArchive aria-hidden="true" />
            Create financial archive
          </button>
        }
      >
        {policyDirty && (
          <p className="policy-inline-note">
            Save or discard policy changes before creating an archive. Archive creation uses your
            saved retention policy.
          </p>
        )}
        {notice && (
          <p className="policy-inline-note policy-success" role="status">
            <Check aria-hidden="true" />
            {notice}
          </p>
        )}
        {financialArchives.isError && (
          <div className="policy-feedback" role="alert">
            <div>
              <strong>Archives could not load</strong>
              <p>
                {financialArchives.error.message}
                {financialArchives.data ? ' Previously loaded entries are shown below.' : ''}
              </p>
              <button
                type="button"
                className="policy-text-button"
                onClick={() => void financialArchives.refetch()}
                disabled={financialArchives.isFetching}
              >
                <RefreshCw aria-hidden="true" />
                Retry archives
              </button>
            </div>
          </div>
        )}
        {financialArchives.isLoading ? (
          <LoadingSkeleton label="Loading financial archives…" />
        ) : financialArchives.data && list.length === 0 ? (
          <div className="policy-empty">
            <FileArchive aria-hidden="true" />
            <h3>No financial archives yet</h3>
            <p>
              Create an archive for a completed year when you are ready. Live records remain
              available.
            </p>
          </div>
        ) : list.length > 0 ? (
          <>
            <div className="archive-list" role="list">
              {list.slice(currentPage * 6, currentPage * 6 + 6).map((entry) => (
                <article role="listitem" className="archive-row" key={entry.id}>
                  <span className="archive-year">
                    <FileArchive aria-hidden="true" />
                    <strong>{entry.calendarYear}</strong>
                  </span>
                  <dl>
                    <div>
                      <dt>Orders</dt>
                      <dd>{entry.recordCount.toLocaleString('en-GB')}</dd>
                    </div>
                    <div>
                      <dt>File size</dt>
                      <dd>{bytes(entry.sizeBytes)}</dd>
                    </div>
                    <div>
                      <dt>Retain until (UTC)</dt>
                      <dd>{date(entry.retainedUntil)}</dd>
                    </div>
                  </dl>
                  <button
                    className="policy-secondary"
                    type="button"
                    onClick={() => setDetail(entry)}
                    aria-label={`View ${entry.calendarYear} archive details`}
                  >
                    Details
                    <ArrowRight aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>
            <div className="archive-pagination">
              <span>
                {list.length} {list.length === 1 ? 'archive' : 'archives'} · page {currentPage + 1}{' '}
                of {pages}
              </span>
              {pages > 1 && (
                <div>
                  <button
                    className="policy-secondary"
                    type="button"
                    disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous archives
                  </button>
                  <button
                    className="policy-secondary"
                    type="button"
                    disabled={currentPage >= pages - 1}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next archives
                  </button>
                </div>
              )}
            </div>
          </>
        ) : null}
        <p className="policy-field-help">
          Archive metadata records the retained-until date and SHA-256 checksum. Changing your
          policy does not rewrite existing archives.
        </p>
      </PolicyCard>
      {create && (
        <AdminDialog
          title="Create financial archive"
          busy={mutation.isPending}
          close={() => setCreate(false)}
        >
          <div className="policy-dialog-body">
            <p>
              Create an annual snapshot of this hotel’s non-synthetic orders and related financial
              records. Live records remain available.
            </p>
            <div className="policy-dialog-field">
              <label htmlFor="archive-calendar-year">Completed calendar year (UTC)</label>
              <select
                id="archive-calendar-year"
                value={year}
                disabled={mutation.isPending}
                onChange={(event) => {
                  setYear(Number(event.target.value));
                  mutation.reset();
                }}
              >
                {Array.from(
                  { length: Math.max(0, previousYear - 1999) },
                  (_, i) => previousYear - i,
                ).map((value) => (
                  <option key={value} value={value}>
                    {value}
                    {value === previousYear ? ' · previous year' : ''}
                  </option>
                ))}
              </select>
              <p>
                1 January {year} to 1 January {year + 1}, exclusive, in UTC.
              </p>
            </div>
            <div className="policy-dialog-summary">
              <strong>{currentProperty.name}</strong>
              <p>
                Saved financial retention:{' '}
                {(
                  currentProperty.retentionPolicy ?? DEFAULT_RETENTION_POLICY
                ).financialRecordDays.toLocaleString('en-GB')}{' '}
                days after the end of the archived year.
              </p>
              <p>
                The server uses the saved policy when creating the archive. Existing archives are
                reused.
              </p>
            </div>
            {existing && (
              <p className="policy-inline-note">
                An archive for {year} already exists. Open its details below.
              </p>
            )}
            {mutation.error && (
              <p className="policy-dialog-error" role="alert">
                {mutation.error.message} The year you selected is preserved. Try again when the
                issue is resolved.
              </p>
            )}
            <div className="policy-dialog-actions">
              <button
                className="policy-secondary"
                type="button"
                disabled={mutation.isPending}
                onClick={() => setCreate(false)}
              >
                Cancel
              </button>
              {existing ? (
                <button
                  type="button"
                  onClick={() => {
                    setCreate(false);
                    setDetail(existing);
                  }}
                >
                  View saved archive
                </button>
              ) : (
                <button type="button" disabled={mutation.isPending} onClick={() => void archive()}>
                  {mutation.isPending ? 'Creating archive…' : 'Create archive'}
                </button>
              )}
            </div>
            <p className="policy-field-help">
              Archive storage must be configured. Creation can take time for large years. Keep this
              panel open until it finishes.
            </p>
          </div>
        </AdminDialog>
      )}
      {detail && (
        <AdminDialog
          title={`${detail.calendarYear} archive details`}
          drawer
          close={() => setDetail(null)}
        >
          <div className="policy-dialog-body">
            <div className="policy-detail-title">
              <FileArchive aria-hidden="true" />
              <h3>Financial archive · {detail.calendarYear}</h3>
              <p>{currentProperty.name}</p>
            </div>
            <dl className="archive-details">
              <div>
                <dt>Calendar period (UTC)</dt>
                <dd>
                  1 January {detail.calendarYear} – 1 January {detail.calendarYear + 1} (exclusive)
                </dd>
              </div>
              <div>
                <dt>Orders recorded</dt>
                <dd>{detail.recordCount.toLocaleString('en-GB')}</dd>
              </div>
              <div>
                <dt>File size</dt>
                <dd>
                  {bytes(detail.sizeBytes)} · {detail.sizeBytes.toLocaleString('en-GB')} bytes
                </dd>
              </div>
              <div>
                <dt>Retain until (UTC)</dt>
                <dd>{date(detail.retainedUntil)}</dd>
              </div>
              <div>
                <dt>Created (UTC)</dt>
                <dd>{date(detail.createdAt)}</dd>
              </div>
              <div>
                <dt>SHA-256 checksum</dt>
                <dd>
                  <code>{detail.sha256}</code>
                </dd>
              </div>
              <div>
                <dt>Archive ID</dt>
                <dd>
                  <code>{detail.id}</code>
                </dd>
              </div>
              {detail.objectKey && (
                <div>
                  <dt>Storage object key</dt>
                  <dd>
                    <code>{detail.objectKey}</code>
                  </dd>
                </div>
              )}
            </dl>
            <p className="policy-field-help">
              Use these details to locate and verify the archive in your configured storage. The
              recorded retention date does not indicate whether a stored object has been deleted.
            </p>
            <button type="button" onClick={() => setDetail(null)}>
              Close details
            </button>
          </div>
        </AdminDialog>
      )}
    </section>
  );
}
