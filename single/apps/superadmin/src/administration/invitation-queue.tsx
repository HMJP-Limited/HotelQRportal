import { InvitationEditor, type InvitationEdit } from './invitation-editor.js';
import { useQuery } from '@tanstack/react-query';
import { useState, useRef } from 'react';
import type { CreateStaffInvitation } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import './invitation-queue.css';

export function InvitationQueue({
  propertyId,
  propertyName,
  refresh,
}: {
  propertyId: string;
  propertyName: string;
  refresh: () => Promise<void>;
}) {
  const [results, setResults] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<InvitationEdit<CreateStaffInvitation> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const queue = useQuery({
    queryKey: ['staff-invitation-queue', propertyId],
    queryFn: () =>
      ownerApi<CreateStaffInvitation[]>(
        '/api/v1/admin/properties/' + propertyId + '/staff-invitation-queue',
      ),
    enabled: !!propertyId,
    refetchOnWindowFocus: false,
    retry: false,
  });
  if (queue.isError)
    return (
      <p role="alert">
        Invitation batch unavailable.{' '}
        <button type="button" onClick={() => void queue.refetch()}>
          Retry
        </button>
      </p>
    );
  if (!queue.data?.length) return null;
  const rows = queue.data;
  const remaining = rows.filter((r) => !results[r.email]);
  const accepted = Object.values(results).filter((s) => s === 'Email accepted').length;
  async function update(newEmail: string | null) {
    if (!edit || busy) return;
    setBusy(true);
    setError('');
    try {
      await ownerApi('/api/v1/admin/properties/' + propertyId + '/staff-invitation-queue', {
        method: 'PATCH',
        body: JSON.stringify({ row: edit.person, newEmail }),
      });
      setEdit(null);
      await queue.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Refresh the invitation batch and try again.');
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (sending.current || !remaining.length) return;
    sending.current = true;
    setBusy(true);
    try {
      for (const row of remaining) {
        try {
          const reply = await ownerApi<{ delivery: string }>(
            '/api/v1/admin/properties/' + propertyId + '/staff-invitation-queue/send',
            { method: 'POST', body: JSON.stringify(row) },
          );
          const outcome =
            reply.delivery === 'email_accepted' ? 'Email accepted' : 'Check delivery history';
          setResults((old) => ({ ...old, [row.email]: outcome }));
        } catch (error) {
          setResults((old) => ({
            ...old,
            [row.email]:
              error instanceof Error ? error.message : 'Check the directory before retrying',
          }));
        }
      }
    } finally {
      sending.current = false;
      setBusy(false);
      await refresh();
    }
  }
  return (
    <section className="staff-panel staff-batch">
      <h3>Staff invitations · {propertyName}</h3>
      <p>
        {rows.length} recipients · {rows[0]?.expiresInHours} hours from issue. Unassigned staff can
        set a password but cannot sign in until given access. Keep this page open while sending.
      </p>
      <ul>
        {rows.map((row) => (
          <li key={row.email}>
            <div>
              <strong>{row.name}</strong>
              <small>{row.email}</small>
            </div>
            <span>
              {row.role === 'supervisor' ? 'Shift Supervisor' : row.role.replaceAll('_', ' ')}
            </span>
            <strong>
              {row.outletId === 'unassigned' ? 'Unassigned · no access' : 'Entire property'}
            </strong>
            <span>{results[row.email] ?? 'Ready'}</span>
            {!results[row.email] && (
              <div className="invitation-actions">
                <button
                  type="button"
                  className="policy-secondary"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setEdit({ person: row, action: 'correct' });
                  }}
                >
                  Change email
                </button>
                <button
                  type="button"
                  className="policy-secondary invitation-remove"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setEdit({ person: row, action: 'delete' });
                  }}
                >
                  Delete invitation
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {edit && (
        <InvitationEditor
          draft
          edit={edit}
          close={() => setEdit(null)}
          submit={update}
          error={error}
          busy={busy}
        />
      )}
      <div role="status">
        {accepted} accepted by email provider · {Object.keys(results).length - accepted} need review
      </div>
      {remaining.length > 0 && (
        <button type="button" disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending invitations…' : 'Send ' + remaining.length + ' invitations'}
        </button>
      )}
    </section>
  );
}
