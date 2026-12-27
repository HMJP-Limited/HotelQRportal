import { useState } from 'react';
import { ownerApi } from '../api.js';

export function StaffAssistance({
  name,
  staffId,
  propertyId,
}: {
  name: string;
  staffId: string;
  propertyId: string;
}) {
  const [busy, wait] = useState(false),
    [error, set] = useState(''),
    [link, open] = useState('');
  return (
    <details className="team-assist">
      <summary>Sign in as staff · read-only</summary>
      <p>
        View {name}’s Staff portal for up to 10 minutes. Your identity and reason are recorded.
        Orders, payments and account changes are blocked.
      </p>
      <form
        className="access-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const reason = String(new FormData(e.currentTarget).get('reason')).trim();
          wait(true);
          set('');
          open('');
          try {
            const data = await ownerApi<{ staff: string; code: string }>(
              '/api/v1/auth/assistance/start',
              { method: 'POST', body: JSON.stringify({ reason, staffId, propertyId }) },
            );
            const url = new URL(data.staff);
            if (url.protocol !== 'https:') throw Error('Invalid Staff portal address.');
            open(url.origin + '/#assist=' + data.code);
          } catch (e) {
            set(e instanceof Error ? e.message : 'Could not start support session.');
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          Reason for assistance
          <input
            name="reason"
            minLength={8}
            required
            maxLength={300}
            placeholder="Describe the issue reported by staff"
            onChange={() => open('')}
          />
        </label>
        <button className="policy-secondary" disabled={busy}>
          {busy ? 'Verifying…' : 'Verify and start assistance'}
        </button>
      </form>
      {link && (
        <p role="status">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setTimeout(() => open(''), 0)}
          >
            Open Staff portal as {name}
          </a>{' '}
          · One use within 45 seconds
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
