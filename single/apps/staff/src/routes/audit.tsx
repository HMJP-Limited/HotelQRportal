import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';

export const Route = createFileRoute('/audit')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (
      !currentUser()?.roles.some((role) => ['property_admin', 'group_admin'].includes(role.role))
    ) {
      throw redirect({ to: '/' });
    }
  },
  component: AuditPage,
});

interface Property {
  id: string;
  name: string;
}

interface AuditEntry {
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

const PAGE_SIZE = 50;

function AuditPage() {
  const [propertyId, setPropertyId] = useState('');
  const [action, setAction] = useState('');
  const [actorId, setActorId] = useState('');
  const [targetType, setTargetType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [properties.data, propertyId]);

  const queryString = useMemo(() => {
    const query = new URLSearchParams({
      propertyId,
      limit: String(PAGE_SIZE),
      offset: String(offset),
    });
    if (action.trim()) query.set('action', action.trim());
    if (actorId.trim()) query.set('actorId', actorId.trim());
    if (targetType.trim()) query.set('targetType', targetType.trim());
    if (from) query.set('from', new Date(from).toISOString());
    if (to) query.set('to', new Date(to).toISOString());
    return query.toString();
  }, [propertyId, action, actorId, targetType, from, to, offset]);
  const audit = useQuery({
    queryKey: ['audit', queryString],
    queryFn: () => api<AuditEntry[]>(`/api/v1/admin/audit?${queryString}`),
    enabled: Boolean(propertyId),
  });

  const changeFilter = (setter: (value: string) => void) => (value: string) => {
    setOffset(0);
    setter(value);
  };

  return (
    <main className="staff-page audit-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Immutable evidence</span>
          <h1>Audit history</h1>
          <p>Review property-sensitive actions. Records cannot be edited or deleted.</p>
        </div>
      </header>

      <section className="staff-panel">
        <div className="scope-bar">
          <label>
            Property
            <select
              value={propertyId}
              onChange={(event) => {
                setOffset(0);
                setPropertyId(event.target.value);
              }}
            >
              {(properties.data ?? []).map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Exact action
            <input
              value={action}
              onChange={(event) => changeFilter(setAction)(event.target.value)}
            />
          </label>
          <label>
            Actor ID
            <input
              value={actorId}
              onChange={(event) => changeFilter(setActorId)(event.target.value)}
            />
          </label>
          <label>
            Target type
            <input
              value={targetType}
              onChange={(event) => changeFilter(setTargetType)(event.target.value)}
            />
          </label>
          <label>
            From
            <input
              type="datetime-local"
              value={from}
              onChange={(event) => changeFilter(setFrom)(event.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="datetime-local"
              value={to}
              onChange={(event) => changeFilter(setTo)(event.target.value)}
            />
          </label>
        </div>
      </section>

      {audit.error ? (
        <p className="form-error" role="alert">
          {audit.error.message}
        </p>
      ) : null}
      <section className="staff-panel">
        <div className="panel-heading">
          <div>
            <h2>Records</h2>
            <p>
              {audit.isLoading ? 'Loading…' : `${audit.data?.length ?? 0} records on this page`}
            </p>
          </div>
        </div>
        <div className="table-wrap" tabIndex={0} aria-label="Audit records">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Target</th>
                <th>Reason</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {(audit.data ?? []).map((entry) => (
                <tr key={entry.id}>
                  <td>{new Date(entry.createdAt).toLocaleString()}</td>
                  <td>
                    <code>{entry.action}</code>
                  </td>
                  <td>
                    {entry.actorType}
                    {entry.actorId ? ` · ${entry.actorId}` : ''}
                  </td>
                  <td>
                    {entry.targetType ?? '—'}
                    {entry.targetId ? ` · ${entry.targetId}` : ''}
                  </td>
                  <td>{entry.reason ?? '—'}</td>
                  <td>
                    <details>
                      <summary>View</summary>
                      <pre>
                        {JSON.stringify({ before: entry.before, after: entry.after }, null, 2)}
                      </pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pagination-row">
          <button
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <span>Page {Math.floor(offset / PAGE_SIZE) + 1}</span>
          <button
            disabled={(audit.data?.length ?? 0) < PAGE_SIZE}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      </section>
    </main>
  );
}
