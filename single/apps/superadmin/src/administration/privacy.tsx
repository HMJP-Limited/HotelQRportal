import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Download, Fingerprint, ShieldCheck, Users } from 'lucide-react';
import { ownerApi as api } from '../api.js';
import { AdminDialog } from './dialog.js';
import { PolicyCard } from './policy-ui.js';
import {
  AccessPage,
  AccessMetric,
  AccessState,
  AccessNotice,
  accessDate,
  useAccessMutation,
  type AccessNavigation,
} from './access-ui.js';
interface Property {
  id: string;
  name: string;
}
interface User {
  id: string;
  propertyId: string | null;
  email: string;
  name: string;
  status: string;
  roleAssignments: Array<{ id: string; role: string; propertyId: string; outletId?: string }>;
}
interface Consent {
  id: string;
  guestSessionId: string | null;
  userId: string | null;
  scope: string;
  granted: boolean;
  version: string;
  createdAt: string;
  withdrawnAt: string | null;
}
const decision = (record: Consent) =>
  record.withdrawnAt ? 'Withdrawn' : record.granted ? 'Granted' : 'Declined';
export function PrivacyPage({
  initialPropertyId = '',
  navigate,
}: { initialPropertyId?: string; navigate?: AccessNavigation } = {}) {
  const client = useQueryClient(),
    [propertyId, setPropertyId] = useState(initialPropertyId),
    [selectedUserId, setSelectedUserId] = useState(''),
    [notice, setNotice] = useState(''),
    [target, setTarget] = useState<User | null>(null),
    [confirmation, setConfirmation] = useState(''),
    [reason, setReason] = useState(''),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [page, setPage] = useState(0);
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  const users = useQuery({
    queryKey: ['privacy-users'],
    queryFn: () => api<User[]>('/api/v1/admin/users'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [properties.data, propertyId]);
  const propertyUsers = (users.data ?? []).filter(
    (user) =>
      user.propertyId === propertyId ||
      user.roleAssignments.some((role) => role.propertyId === propertyId),
  );
  useEffect(() => {
    if (!propertyUsers.some((user) => user.id === selectedUserId))
      setSelectedUserId(propertyUsers[0]?.id ?? '');
  }, [propertyUsers, selectedUserId]);
  const subject = propertyUsers.find((user) => user.id === selectedUserId);
  const consents = useInfiniteQuery({
    queryKey: ['privacy-consents', propertyId],
    queryFn: ({ pageParam }) =>
      api<Consent[]>(
        `/api/v1/admin/privacy/consents?${new URLSearchParams({ propertyId, limit: '200', ...(pageParam ? { cursor: pageParam } : {}) })}`,
      ),
    initialPageParam: '',
    getNextPageParam: (page) => (page.length >= 200 ? page.at(-1)?.id : undefined),
    enabled: !!propertyId,
  });
  const exportDsar = useAccessMutation(
    (user: User) =>
      api<Record<string, unknown>>('/api/v1/admin/privacy/dsar/export', {
        method: 'POST',
        body: JSON.stringify({ userId: user.id }),
      }),
    (bundle, user) => {
      const url = URL.createObjectURL(
          new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }),
        ),
        anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `hotelqr-dsar-${user.id}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`DSAR export generated for ${user.name} and audit logged.`);
    },
  );
  const eraseDsar = useAccessMutation(
    (input: { user: User; reason: string }) =>
      api('/api/v1/admin/privacy/dsar/erase', {
        method: 'POST',
        body: JSON.stringify({ userId: input.user.id, reason: input.reason }),
      }),
    async () => {
      setTarget(null);
      setReason('');
      setConfirmation('');
      setNotice('The staff identity was erased and operational history was pseudonymised.');
      await client.invalidateQueries({ queryKey: ['privacy-users'] });
    },
  );
  const busy = exportDsar.isPending || eraseDsar.isPending;
  const records = consents.data?.pages.flat() ?? [],
    visible = records.filter(
      (record) =>
        (filter === 'all' || decision(record).toLowerCase() === filter) &&
        `${record.userId ?? record.guestSessionId ?? ''} ${record.scope} ${record.version}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    ),
    pages = Math.max(1, Math.ceil(visible.length / 20)),
    current = Math.min(page, pages - 1),
    rows = visible.slice(current * 20, current * 20 + 20);
  return (
    <AccessPage
      title="Privacy register"
      description="Review consent decisions and fulfil verified staff data-subject requests for the selected hotel."
      section="access/privacy"
      navigate={navigate}
    >
      <AccessNotice notice={notice} error={exportDsar.error?.message} />
      <div className="access-scope">
        <label>
          Property
          <select
            value={propertyId}
            disabled={busy}
            onChange={(event) => {
              setPropertyId(event.target.value);
              setPage(0);
              setNotice('');
            }}
          >
            {properties.data?.map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <AccessState error={properties.error} retry={() => void properties.refetch()} />
      <div className="access-metrics access-metrics--three">
        <AccessMetric
          icon={Fingerprint}
          label="RECORDED DECISIONS"
          value={consents.data ? records.length : consents.isError ? 'Unavailable' : '…'}
          detail="Returned for this property"
        />
        <AccessMetric
          icon={ShieldCheck}
          label="CURRENTLY GRANTED"
          value={
            consents.data
              ? records.filter((record) => record.granted && !record.withdrawnAt).length
              : '—'
          }
          detail="Granted without a withdrawal timestamp"
        />
        <AccessMetric
          icon={Users}
          label="WITHDRAWN DECISIONS"
          value={consents.data ? records.filter((record) => record.withdrawnAt).length : '—'}
          detail="Records with a withdrawal timestamp"
        />
      </div>
      <PolicyCard
        icon={Users}
        title="Staff data requests"
        description="Select the verified subject before exporting data or recording an erasure decision."
      >
        <AccessState
          loading={users.isPending}
          error={users.error}
          retry={() => void users.refetch()}
        />
        <div className="access-request-layout">
          <div className="access-form">
            <label>
              Staff subject
              <select
                aria-label="Staff subject"
                value={selectedUserId}
                disabled={busy || !propertyUsers.length}
                onChange={(event) => {
                  setSelectedUserId(event.target.value);
                  setNotice('');
                }}
              >
                {!propertyUsers.length && <option value="">No staff available</option>}
                {propertyUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name} · {user.email} · {user.status}
                  </option>
                ))}
              </select>
            </label>
            {subject && (
              <p className="access-subject">
                <strong>{subject.name}</strong>
                <span>{subject.email}</span>
                <span className="access-tag">{subject.status}</span>
              </p>
            )}
            <div className="access-dialog-actions">
              <button
                disabled={!subject || busy}
                onClick={() => {
                  if (subject) void exportDsar.run(subject);
                }}
              >
                <Download aria-hidden="true" />
                {exportDsar.isPending ? 'Preparing export…' : 'Export JSON'}
              </button>
              <button
                className="access-danger"
                disabled={!subject || busy}
                onClick={() => {
                  if (subject) {
                    eraseDsar.reset();
                    setReason('');
                    setConfirmation('');
                    setTarget(subject);
                  }
                }}
              >
                Erase identity
              </button>
            </div>
          </div>
          <aside className="access-inline-help">
            <h3>Request handling</h3>
            <p>
              Credential secrets and PSP card data are excluded from exports. Erasure removes login,
              roles and credentials and pseudonymises mutable operational identifiers.
            </p>
            <p>
              Immutable audit evidence is retained under the configured policy, with the decision
              appended to it.
            </p>
          </aside>
        </div>
      </PolicyCard>
      <PolicyCard
        icon={Fingerprint}
        title="Consent register"
        description="Versioned decisions loaded for this property. Phone ciphertext is not exposed here."
      >
        <div className="access-filter-grid access-filter-grid--compact">
          <label>
            Search consent records
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Subject reference, scope or notice version"
            />
          </label>
          <label>
            Decision
            <select
              aria-label="Decision"
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setPage(0);
              }}
            >
              <option value="all">All decisions</option>
              <option value="granted">Granted</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="declined">Declined</option>
            </select>
          </label>
        </div>
        <AccessState
          loading={consents.isPending}
          error={consents.error}
          retry={() => void consents.refetch()}
        />
        {consents.data && (
          <>
            <p className="access-count">
              {visible.length} matching decisions · page {current + 1} of {pages}
            </p>
            <div className="access-table" role="region" tabIndex={0} aria-label="Consent records">
              <table>
                <thead>
                  <tr>
                    <th>Subject reference</th>
                    <th>Scope & notice</th>
                    <th>Decision</th>
                    <th>Recorded</th>
                    <th>Withdrawn</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((record) => (
                    <tr key={record.id}>
                      <td>
                        {record.userId ? 'Staff' : 'Guest'}{' '}
                        <code>{record.userId ?? record.guestSessionId ?? 'Not recorded'}</code>
                      </td>
                      <td>
                        <strong>{record.scope}</strong>
                        <small>{record.version}</small>
                      </td>
                      <td>
                        <span className="access-tag">{decision(record)}</span>
                      </td>
                      <td>{accessDate(record.createdAt)}</td>
                      <td>{accessDate(record.withdrawnAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!rows.length && <AccessState>No consent decisions match these filters.</AccessState>}
            <div className="access-pagination">
              <button
                className="policy-secondary"
                disabled={current === 0}
                onClick={() => setPage(current - 1)}
              >
                Previous
              </button>
              <span>
                {current + 1} / {pages}
              </span>
              <button
                className="policy-secondary"
                disabled={current >= pages - 1}
                onClick={() => setPage(current + 1)}
              >
                Next
              </button>
            </div>
          </>
        )}
        {consents.hasNextPage && (
          <button
            type="button"
            className="policy-secondary"
            disabled={consents.isFetchingNextPage}
            onClick={() => void consents.fetchNextPage()}
          >
            {consents.isFetchingNextPage ? 'Loading older decisions…' : 'Load older decisions'}
          </button>
        )}
        <p className="access-context">
          Search and decision filters apply to loaded records. Load older decisions to expand the
          register.
        </p>
      </PolicyCard>
      {target && (
        <AdminDialog
          title="Erase staff identity"
          busy={eraseDsar.isPending}
          close={() => setTarget(null)}
        >
          <form
            className="access-dialog-body access-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (confirmation === 'ERASE' && reason.trim())
                await eraseDsar.run({ user: target, reason: reason.trim() });
            }}
          >
            <p>
              You are recording permanent identity erasure for <strong>{target.name}</strong> (
              {target.email}). This removes their login access.
            </p>
            <label>
              Verified decision reason
              <textarea
                required
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                disabled={eraseDsar.isPending}
              />
            </label>
            <label>
              Type ERASE to confirm
              <input
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
                disabled={eraseDsar.isPending}
              />
            </label>
            <AccessNotice error={eraseDsar.error?.message} />
            <div className="access-dialog-actions">
              <button
                type="button"
                className="policy-secondary"
                disabled={eraseDsar.isPending}
                onClick={() => setTarget(null)}
              >
                Cancel
              </button>
              <button
                className="access-danger"
                disabled={eraseDsar.isPending || confirmation !== 'ERASE' || !reason.trim()}
              >
                {eraseDsar.isPending ? 'Erasing…' : 'Confirm identity erasure'}
              </button>
            </div>
          </form>
        </AdminDialog>
      )}
    </AccessPage>
  );
}
