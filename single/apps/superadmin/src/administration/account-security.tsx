import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { clearOwnerSession } from '../auth.js';
export function OwnerAccountSecurity() {
  const [error, setError] = useState('');
  const sessions = useQuery({
    queryKey: ['owner-security-sessions'],
    queryFn: () =>
      ownerApi<
        Array<{
          id: string;
          familyId: string;
          createdAt: string;
          expiresAt: string;
          mfaAt: string | null;
        }>
      >('/api/v1/auth/sessions'),
  });
  const action = useMutation({
    mutationFn: (input: { path: string; body?: unknown; method: string }) =>
      ownerApi(input.path, {
        method: input.method,
        body: input.body ? JSON.stringify(input.body) : undefined,
      }),
    onSuccess: () => {
      clearOwnerSession();
      window.location.assign('/login');
    },
  });
  return (
    <div className="owner-page admin-workspace">
      <header className="staff-page__header">
        <span className="staff-eyebrow">Access & Audit</span>
        <h1>Account Security</h1>
        <p>
          Manage the Hotel Super Admin’s password and active sessions. Staff credential
          administration is available under Staff Management.
        </p>
      </header>
      {(error || action.error) && (
        <p role="alert" className="form-error">
          {error || action.error?.message}
        </p>
      )}
      <section className="staff-panel">
        <h2>Change your password</h2>
        <form
          className="admin-form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (f.get('newPassword') !== f.get('confirmPassword')) {
              setError('The new passwords must match');
              return;
            }
            setError('');
            action.mutate({
              path: '/api/v1/auth/password/change',
              method: 'POST',
              body: {
                currentPassword: f.get('currentPassword'),
                newPassword: f.get('newPassword'),
              },
            });
          }}
        >
          <label>
            Current password
            <input
              type="password"
              name="currentPassword"
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            New password
            <input
              type="password"
              name="newPassword"
              autoComplete="new-password"
              minLength={12}
              maxLength={256}
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              minLength={12}
              maxLength={256}
              required
            />
          </label>
          <button disabled={action.isPending}>Change password and sign out</button>
        </form>
      </section>
      <section className="staff-panel">
        <h2>Active sessions</h2>
        {sessions.error ? (
          <p role="alert">{sessions.error.message}</p>
        ) : sessions.isLoading ? (
          <p role="status">Loading sessions…</p>
        ) : (
          <ul>
            {sessions.data?.map((s) => (
              <li key={s.id}>
                Session {s.familyId.slice(0, 8)} · Started {new Date(s.createdAt).toLocaleString()}{' '}
                · Expires {new Date(s.expiresAt).toLocaleDateString()}{' '}
                {s.mfaAt ? '· MFA verified' : ''}
              </li>
            ))}
          </ul>
        )}
        <button
          disabled={action.isPending}
          onClick={() => {
            if (window.confirm('Sign out every device, including this one?'))
              action.mutate({ path: '/api/v1/auth/sessions', method: 'DELETE' });
          }}
        >
          Sign out all devices
        </button>
      </section>
    </div>
  );
}
