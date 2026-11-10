import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { FileClock, Filter, Search, ShieldCheck } from 'lucide-react';
import { AuditQuerySchema } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import { PolicyCard } from './policy-ui.js';
import { AdminDialog } from './dialog.js';
import {
  AccessPage,
  AccessMetric,
  AccessState,
  accessDate,
  type AccessNavigation,
} from './access-ui.js';
interface Property {
  id: string;
  name: string;
}
export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorType: string;
  propertyId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}
const empty = { action: '', actorId: '', targetType: '', from: '', to: '' };
const PAGE_SIZE = 50;
export function AuditPage({
  initialPropertyId = '',
  navigate,
}: { initialPropertyId?: string; navigate?: AccessNavigation } = {}) {
  const [propertyId, setPropertyId] = useState(initialPropertyId),
    [draft, setDraft] = useState(empty),
    [filters, setFilters] = useState(empty),
    [offset, setOffset] = useState(0),
    [error, setError] = useState(''),
    [selected, setSelected] = useState<AuditEntry | null>(null);
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [properties.data, propertyId]);
  const queryString = useMemo(() => {
    const q = new URLSearchParams({ propertyId, limit: String(PAGE_SIZE), offset: String(offset) });
    for (const [key, value] of Object.entries(filters)) if (value) q.set(key, value);
    return q.toString();
  }, [propertyId, filters, offset]);
  const audit = useQuery({
    queryKey: ['audit', queryString],
    queryFn: () => api<AuditEntry[]>(`/api/v1/admin/audit?${queryString}`),
    enabled: !!propertyId,
  });
  const records = audit.data ?? [],
    activeFilters = Object.values(filters).filter(Boolean).length;
  const open = (entry: AuditEntry) => (
    <button
      type="button"
      className="policy-secondary"
      onClick={() => setSelected(entry)}
      aria-label={`View event ${entry.action} ${entry.id}`}
    >
      View evidence
    </button>
  );
  return (
    <AccessPage
      title="Audit history"
      description="Find property-sensitive actions and inspect their recorded evidence. Audit records cannot be edited or deleted."
      section="access/audit"
      navigate={navigate}
    >
      <div className="access-metrics">
        <AccessMetric
          icon={FileClock}
          label="RECORDS ON THIS PAGE"
          value={audit.data ? records.length : audit.isError ? 'Unavailable' : '…'}
          detail={`Page ${Math.floor(offset / PAGE_SIZE) + 1} · up to 50 records`}
        />
        <AccessMetric
          icon={ShieldCheck}
          label="AUDIT EVIDENCE"
          value="Read only"
          detail="Review recorded changes and operational reasons"
        />
      </div>
      <PolicyCard
        title="Find an event"
        description="Apply an exact action, actor or target filter. Times use your browser’s local time zone."
        icon={Filter}
      >
        <AccessState error={properties.error} retry={() => void properties.refetch()} />
        <form
          className="access-filter-grid"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            try {
              const normalized = {
                ...draft,
                action: draft.action.trim(),
                actorId: draft.actorId.trim(),
                targetType: draft.targetType.trim(),
                from: draft.from ? new Date(draft.from).toISOString() : '',
                to: draft.to ? new Date(draft.to).toISOString() : '',
              };
              const checked = AuditQuerySchema.safeParse({
                propertyId,
                ...Object.fromEntries(Object.entries(normalized).filter(([, value]) => value)),
                limit: PAGE_SIZE,
                offset: 0,
              });
              if (!checked.success) {
                setError(checked.error.issues.map((issue) => issue.message).join(' '));
                return;
              }
              setError('');
              setOffset(0);
              setFilters(normalized);
            } catch {
              setError('Enter valid start and end dates.');
            }
          }}
        >
          <label>
            Property
            <select
              value={propertyId}
              onChange={(event) => {
                setPropertyId(event.target.value);
                setOffset(0);
                setSelected(null);
              }}
            >
              {properties.data?.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Exact action
            <input
              value={draft.action}
              maxLength={200}
              placeholder="e.g. admin.staff.profile.updated"
              onChange={(event) => setDraft({ ...draft, action: event.target.value })}
            />
          </label>
          <label>
            Actor ID
            <input
              value={draft.actorId}
              maxLength={200}
              onChange={(event) => setDraft({ ...draft, actorId: event.target.value })}
            />
          </label>
          <label>
            Target type
            <input
              value={draft.targetType}
              maxLength={120}
              placeholder="e.g. staff"
              onChange={(event) => setDraft({ ...draft, targetType: event.target.value })}
            />
          </label>
          <label>
            From
            <input
              type="datetime-local"
              value={draft.from}
              onChange={(event) => setDraft({ ...draft, from: event.target.value })}
            />
          </label>
          <label>
            To
            <input
              type="datetime-local"
              value={draft.to}
              onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            />
          </label>
          <div className="access-filter-actions">
            <button type="submit" disabled={!propertyId || audit.isFetching}>
              <Search aria-hidden="true" />
              Apply filters
            </button>
            <button
              type="button"
              className="policy-secondary"
              onClick={() => {
                setDraft(empty);
                setFilters(empty);
                setOffset(0);
                setError('');
              }}
            >
              Clear filters
            </button>
            <span>{activeFilters} applied filters</span>
          </div>
        </form>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </PolicyCard>
      <PolicyCard
        title="Recorded activity"
        description={`${records.length} records on the current page · newest first`}
        icon={FileClock}
        actions={
          <button
            type="button"
            className="policy-secondary"
            disabled={audit.isFetching || !propertyId}
            onClick={() => void audit.refetch()}
          >
            Refresh records
          </button>
        }
      >
        <AccessState
          loading={audit.isPending}
          error={audit.error}
          retry={() => void audit.refetch()}
        />
        {audit.data && (
          <>
            <div
              className="access-records-desktop access-table"
              role="region"
              tabIndex={0}
              aria-label="Audit records"
            >
              <table>
                <thead>
                  <tr>
                    <th>Recorded</th>
                    <th>Action</th>
                    <th>Actor & target</th>
                    <th>Reason</th>
                    <th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((entry) => (
                    <tr key={entry.id}>
                      <td>{accessDate(entry.createdAt)}</td>
                      <td>
                        <code>{entry.action}</code>
                      </td>
                      <td>
                        <strong>{entry.actorType}</strong>
                        <small>{entry.actorId ?? 'No actor ID'}</small>
                        <small>
                          {entry.targetType ?? 'No target type'} ·{' '}
                          {entry.targetId ?? 'No target ID'}
                        </small>
                      </td>
                      <td>{entry.reason ?? 'Not recorded'}</td>
                      <td>{open(entry)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="access-records-mobile">
              {records.map((entry) => (
                <article className="access-record" key={entry.id}>
                  <span className="access-tag">{entry.actorType}</span>
                  <h3>{entry.action}</h3>
                  <p>{accessDate(entry.createdAt)}</p>
                  <p>{entry.reason ?? 'No reason recorded'}</p>
                  {open(entry)}
                </article>
              ))}
            </div>
            {!records.length && (
              <AccessState>No audit records match the applied filters.</AccessState>
            )}
          </>
        )}
        <div className="access-pagination">
          <button
            className="policy-secondary"
            type="button"
            disabled={offset === 0 || audit.isFetching}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <span>Page {Math.floor(offset / PAGE_SIZE) + 1}</span>
          <button
            className="policy-secondary"
            type="button"
            disabled={
              records.length < PAGE_SIZE ||
              audit.isFetching ||
              audit.isError ||
              offset + PAGE_SIZE > 100000
            }
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      </PolicyCard>
      {selected && (
        <AdminDialog title="Audit event evidence" drawer close={() => setSelected(null)}>
          <div className="access-dialog-body">
            <h3>{selected.action}</h3>
            <dl className="access-detail-values">
              {[
                ['Event ID', selected.id],
                ['Recorded', accessDate(selected.createdAt)],
                ['Actor type', selected.actorType],
                ['Actor ID', selected.actorId],
                ['Target type', selected.targetType],
                ['Target ID', selected.targetId],
                ['Reason', selected.reason],
                ['IP address', selected.ip],
                ['User agent', selected.userAgent],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value ?? 'Not recorded'}</dd>
                </div>
              ))}
            </dl>
            <h3>Before</h3>
            <pre className="access-evidence">{JSON.stringify(selected.before, null, 2)}</pre>
            <h3>After</h3>
            <pre className="access-evidence">{JSON.stringify(selected.after, null, 2)}</pre>
          </div>
        </AdminDialog>
      )}
    </AccessPage>
  );
}
