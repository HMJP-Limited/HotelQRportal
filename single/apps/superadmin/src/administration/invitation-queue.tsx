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
  async function send() {
    if (sending.current || !remaining.length) return;
    sending.current = true;
    setBusy(true);
    try {
      for (const row of remaining) {
        try {
          const reply = await ownerApi<{ delivery: string }>(
            '/api/v1/admin/staff/invitations?createOnly=true',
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
            <span>{row.role === 'manager' ? 'Shift manager' : row.role.replaceAll('_', ' ')}</span>
            <strong>
              {row.outletId === 'unassigned' ? 'Unassigned · no access' : 'Entire property'}
            </strong>
            <span>{results[row.email] ?? 'Ready'}</span>
          </li>
        ))}
      </ul>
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
