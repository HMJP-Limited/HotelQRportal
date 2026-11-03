import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api.js';
import { clearSession, isAuthenticated } from '../lib/auth.js';

export const Route = createFileRoute('/security')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: SecurityPage,
});

interface AuthCapabilities {
  passkeyEnabled: boolean;
  badgeEnabled: boolean;
}

interface PasskeyRecord {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

interface ActiveSession {
  id: string;
  familyId: string;
  createdAt: string;
  expiresAt: string;
  mfaAt: string | null;
}

function SecurityPage() {
  const client = useQueryClient();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const capabilities = useQuery({
    queryKey: ['auth-capabilities'],
    queryFn: () => api<AuthCapabilities>('/api/v1/auth/sso/status'),
  });
  const passkeys = useQuery({
    queryKey: ['staff-passkeys'],
    queryFn: () => api<PasskeyRecord[]>('/api/v1/auth/passkeys'),
    enabled: capabilities.data?.passkeyEnabled === true,
  });
  const sessions = useQuery({
    queryKey: ['staff-sessions'],
    queryFn: () => api<ActiveSession[]>('/api/v1/auth/sessions'),
  });
  const ownBadges = useQuery({
    queryKey: ['own-staff-badges'],
    queryFn: () =>
      api<Array<{ id: string; label: string; expiresAt: string | null; revokedAt: string | null }>>(
        '/api/v1/auth/badges',
      ),
  });
  const pinChange = useMutation({
    mutationFn: (input: { id: string; currentPin: string; newPin: string }) =>
      api(`/api/v1/auth/badges/${input.id}/pin`, {
        method: 'POST',
        body: JSON.stringify({ currentPin: input.currentPin, newPin: input.newPin }),
      }),
    onSuccess: () => finishSecuritySignOut(),
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Could not change the card PIN.'),
  });
  const registerPasskey = useMutation({
    mutationFn: async (name: string) => {
      if (!browserSupportsWebAuthn()) throw new Error('This browser does not support passkeys.');
      const ceremony = await api<{
        challengeId: string;
        options: Parameters<typeof startRegistration>[0]['optionsJSON'];
      }>('/api/v1/auth/passkeys/registration/options', { method: 'POST', body: '{}' });
      const response = await startRegistration({ optionsJSON: ceremony.options });
      return api('/api/v1/auth/passkeys/registration/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId: ceremony.challengeId, response, name }),
      });
    },
    onSuccess: async () => {
      setError('');
      setNotice('Passkey registered. You can now use it from staff sign-in.');
      await client.invalidateQueries({ queryKey: ['staff-passkeys'] });
    },
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Passkey setup failed.'),
  });

  const removePasskey = useMutation({
    mutationFn: (id: string) =>
      api(`/api/v1/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Passkey removed.');
      await client.invalidateQueries({ queryKey: ['staff-passkeys'] });
    },
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Could not remove passkey.'),
  });

  const changePassword = useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api('/api/v1/auth/password/change', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => finishSecuritySignOut(),
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Could not change password.'),
  });

  const revokeAllSessions = useMutation({
    mutationFn: () => api('/api/v1/auth/sessions', { method: 'DELETE' }),
    onSuccess: () => finishSecuritySignOut(),
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Could not sign out other devices.'),
  });

  const finishSecuritySignOut = () => {
    clearSession();
    window.location.assign('/login');
  };

  return (
    <main className="staff-page security-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Identity & access</span>
          <h1>Security</h1>
          <p>Manage your password, personal passkeys and active sessions.</p>
        </div>
      </header>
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

      <div className="security-grid">
        <section className="staff-panel security-account">
          <div className="panel-heading">
            <div>
              <h2>Password</h2>
              <p>Changing it signs out every browser and shared terminal immediately.</p>
            </div>
          </div>
          <form
            className="compact-form"
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
              const form = new FormData(event.currentTarget);
              const newPassword = String(form.get('newPassword') ?? '');
              if (newPassword !== String(form.get('confirmPassword') ?? '')) {
                setError('New passwords do not match.');
                return;
              }
              changePassword.mutate({
                currentPassword: String(form.get('currentPassword') ?? ''),
                newPassword,
              });
            }}
          >
            <label>
              Current password
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              New password
              <input
                name="newPassword"
                type="password"
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                name="confirmPassword"
                type="password"
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
                required
              />
            </label>
            <button disabled={changePassword.isPending}>Change password</button>
          </form>
        </section>

        <section className="staff-panel security-sessions">
          <div className="panel-heading">
            <div>
              <h2>Active sessions</h2>
              <p>Review active sign-in families and close access across all devices.</p>
            </div>
          </div>
          <ul className="security-credential-list">
            {(sessions.data ?? []).map((session) => (
              <li key={session.id}>
                <div>
                  <strong>Session {session.familyId.slice(0, 8)}</strong>
                  <span>
                    Started {formatDateTime(session.createdAt)} · Expires{' '}
                    {formatDateTime(session.expiresAt)}
                    {session.mfaAt ? ' · MFA verified' : ''}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {!sessions.isLoading && !sessions.data?.length ? (
            <p className="panel-empty">No active refresh sessions.</p>
          ) : null}
          <button
            className="security-revoke-all"
            disabled={revokeAllSessions.isPending}
            onClick={() => {
              if (window.confirm('Sign out every device, including this one?')) {
                revokeAllSessions.mutate();
              }
            }}
          >
            Sign out all devices
          </button>
        </section>

        <section className="staff-panel">
          <h2>My staff cards</h2>
          <p>
            Your hotel administrator issues and replaces staff cards. Change a card PIN here using
            its current PIN.
          </p>
          {ownBadges.isError ? (
            <p role="alert">{ownBadges.error.message}</p>
          ) : ownBadges.isLoading ? (
            <p role="status">Loading your staff cards…</p>
          ) : ownBadges.data?.filter(
              (b) => !b.revokedAt && (!b.expiresAt || new Date(b.expiresAt) > new Date()),
            ).length ? (
            <form
              className="compact-form"
              onSubmit={(event) => {
                event.preventDefault();
                const f = new FormData(event.currentTarget);
                if (f.get('newPin') !== f.get('confirmPin')) {
                  setError('PINs must match.');
                  return;
                }
                pinChange.mutate({
                  id: String(f.get('badgeId')),
                  currentPin: String(f.get('currentPin')),
                  newPin: String(f.get('newPin')),
                });
              }}
            >
              <label>
                Staff card
                <select name="badgeId">
                  {ownBadges.data
                    .filter(
                      (b) => !b.revokedAt && (!b.expiresAt || new Date(b.expiresAt) > new Date()),
                    )
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label} · {b.id.slice(0, 8).toUpperCase()}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Current PIN
                <input
                  type="password"
                  name="currentPin"
                  autoComplete="off"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  required
                />
              </label>
              <label>
                New PIN
                <input
                  type="password"
                  name="newPin"
                  autoComplete="new-password"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  required
                />
              </label>
              <label>
                Confirm new PIN
                <input
                  type="password"
                  name="confirmPin"
                  autoComplete="new-password"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  required
                />
              </label>
              <button disabled={pinChange.isPending}>Change PIN and sign out</button>
            </form>
          ) : (
            <p>No active staff cards. Ask your hotel administrator if you need badge access.</p>
          )}
        </section>
        <section className="staff-panel security-passkeys">
          <div className="panel-heading">
            <div>
              <h2>Personal passkeys</h2>
              <p>Face, fingerprint, device PIN, or hardware security key.</p>
            </div>
          </div>
          {capabilities.data?.passkeyEnabled ? (
            <>
              <form
                className="inline-form security-register-form"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  registerPasskey.mutate(String(form.get('name') ?? 'My passkey'));
                }}
              >
                <input
                  name="name"
                  maxLength={80}
                  placeholder="e.g. Maya’s phone"
                  aria-label="Passkey name"
                  required
                />
                <button disabled={registerPasskey.isPending}>Add passkey</button>
              </form>
              <ul className="security-credential-list">
                {(passkeys.data ?? []).map((passkey) => (
                  <li key={passkey.id}>
                    <div>
                      <strong>{passkey.name}</strong>
                      <span>
                        {passkey.backedUp ? 'Synced passkey' : 'Device passkey'} · Added{' '}
                        {formatDate(passkey.createdAt)}
                      </span>
                    </div>
                    <button
                      className="danger-link"
                      onClick={() => removePasskey.mutate(passkey.id)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              {!passkeys.isLoading && !passkeys.data?.length ? (
                <p className="panel-empty">No passkeys registered yet.</p>
              ) : null}
            </>
          ) : (
            <p className="panel-empty">
              Passkeys are disabled until the staff RP ID and HTTPS origin are configured.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
