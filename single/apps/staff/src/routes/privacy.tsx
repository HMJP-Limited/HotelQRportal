import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';

export const Route = createFileRoute('/privacy')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (
      !currentUser()?.roles.some((role) => ['property_admin', 'group_admin'].includes(role.role))
    ) {
      throw redirect({ to: '/' });
    }
  },
  component: PrivacyPage,
});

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

function PrivacyPage() {
  const client = useQueryClient();
  const [propertyId, setPropertyId] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [notice, setNotice] = useState('');
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [properties.data, propertyId]);
  const users = useQuery({
    queryKey: ['privacy-users'],
    queryFn: () => api<User[]>('/api/v1/admin/users'),
  });
  const propertyUsers = (users.data ?? []).filter(
    (user) =>
      user.propertyId === propertyId ||
      user.roleAssignments.some((role) => role.propertyId === propertyId),
  );
  useEffect(() => {
    if (!propertyUsers.some((user) => user.id === selectedUserId)) {
      setSelectedUserId(propertyUsers[0]?.id ?? '');
    }
  }, [propertyUsers, selectedUserId]);
  const consents = useQuery({
    queryKey: ['privacy-consents', propertyId],
    queryFn: () => api<Consent[]>(`/api/v1/admin/privacy/consents?propertyId=${propertyId}`),
    enabled: Boolean(propertyId),
  });
  const exportDsar = useMutation({
    mutationFn: () =>
      api<Record<string, unknown>>('/api/v1/admin/privacy/dsar/export', {
        method: 'POST',
        body: JSON.stringify({ userId: selectedUserId }),
      }),
    onSuccess: (bundle) => {
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `hotelqr-dsar-${selectedUserId}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice('DSAR export generated and audit logged.');
    },
  });
  const eraseDsar = useMutation({
    mutationFn: (reason: string) =>
      api('/api/v1/admin/privacy/dsar/erase', {
        method: 'POST',
        body: JSON.stringify({ userId: selectedUserId, reason }),
      }),
    onSuccess: async () => {
      setNotice('The staff identity was erased and operational history was pseudonymised.');
      await client.invalidateQueries({ queryKey: ['privacy-users'] });
    },
  });
  const error = exportDsar.error?.message ?? eraseDsar.error?.message;

  return (
    <main className="staff-page privacy-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">NDPA operations</span>
          <h1>Privacy register</h1>
          <p>Review lawful consent and fulfil staff data-subject requests.</p>
        </div>
      </header>
      <div className="scope-bar">
        <label>
          Property
          <select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
            {(properties.data ?? []).map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {notice ? (
        <p className="form-success" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="privacy-grid">
        <div className="staff-panel">
          <div className="panel-heading">
            <div>
              <h2>Staff DSAR</h2>
              <p>Credential secrets and PSP card data are excluded from platform exports.</p>
            </div>
          </div>
          <label className="privacy-user-select">
            Staff subject
            <select
              value={selectedUserId}
              onChange={(event) => setSelectedUserId(event.target.value)}
            >
              {propertyUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name} · {user.email} · {user.status}
                </option>
              ))}
            </select>
          </label>
          <div className="privacy-actions">
            <button
              disabled={!selectedUserId || exportDsar.isPending}
              onClick={() => exportDsar.mutate()}
            >
              Export JSON
            </button>
            <button
              className="privacy-erase"
              disabled={!selectedUserId || eraseDsar.isPending}
              onClick={() => {
                const confirmation = window.prompt(
                  'Type ERASE to confirm permanent identity erasure.',
                );
                if (confirmation !== 'ERASE') return;
                const reason = window.prompt('Record the verified DSAR decision reason.');
                if (reason?.trim()) eraseDsar.mutate(reason.trim());
              }}
            >
              Erase identity
            </button>
          </div>
          <p className="privacy-note">
            Erasure disables login, removes roles and credentials, and pseudonymises mutable
            operational identifiers. Immutable audit evidence is retained under the compliance
            policy, with the erasure decision appended to it.
          </p>
        </div>

        <div className="staff-panel">
          <div className="panel-heading">
            <div>
              <h2>Consent posture</h2>
              <p>Versioned decisions; phone ciphertext is never exposed here.</p>
            </div>
          </div>
          <div className="consent-summary">
            <div>
              <strong>{consents.data?.length ?? 0}</strong>
              <span>Recorded decisions</span>
            </div>
            <div>
              <strong>
                {
                  (consents.data ?? []).filter((record) => record.granted && !record.withdrawnAt)
                    .length
                }
              </strong>
              <span>Currently granted</span>
            </div>
            <div>
              <strong>{(consents.data ?? []).filter((record) => record.withdrawnAt).length}</strong>
              <span>Withdrawn / expired</span>
            </div>
          </div>
        </div>

        <div className="staff-panel span-2">
          <div className="panel-heading">
            <div>
              <h2>Consent register</h2>
              <p>Newest decisions first, limited to the selected property.</p>
            </div>
          </div>
          <div className="table-wrap" tabIndex={0} aria-label="Consent records">
            <table>
              <thead>
                <tr>
                  <th>Subject reference</th>
                  <th>Scope</th>
                  <th>Notice version</th>
                  <th>Decision</th>
                  <th>Recorded</th>
                  <th>Withdrawn</th>
                </tr>
              </thead>
              <tbody>
                {(consents.data ?? []).map((record) => (
                  <tr key={record.id}>
                    <td>
                      <strong>
                        {record.userId
                          ? `Staff ${short(record.userId)}`
                          : `Guest ${short(record.guestSessionId ?? '')}`}
                      </strong>
                    </td>
                    <td>
                      <span className="status-pill">{record.scope}</span>
                    </td>
                    <td>{record.version}</td>
                    <td>
                      <span
                        className={`status-pill ${record.granted && !record.withdrawnAt ? 'consent-granted' : 'consent-withdrawn'}`}
                      >
                        {record.granted && !record.withdrawnAt ? 'granted' : 'withdrawn'}
                      </span>
                    </td>
                    <td>{new Date(record.createdAt).toLocaleString()}</td>
                    <td>
                      {record.withdrawnAt ? new Date(record.withdrawnAt).toLocaleString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!consents.isLoading && !consents.data?.length ? (
            <p className="panel-empty">No consent decisions recorded for this property.</p>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function short(value: string) {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value;
}
