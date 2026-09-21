import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api.js';
import { clearSession, currentUser, isAuthenticated } from '../lib/auth.js';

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

interface AdminUser {
  id: string;
  name: string;
  email: string;
  status: string;
}

interface BadgeRecord {
  id: string;
  label: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

interface IssuedBadge {
  id: string;
  userId: string;
  label: string;
  expiresAt: string | null;
  credential: string;
  qrCodeDataUrl: string;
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
  const user = currentUser();
  const canManageBadges = Boolean(
    user?.roles.some((role) => role.role === 'group_admin' || role.role === 'property_admin'),
  );
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [issuedBadge, setIssuedBadge] = useState<IssuedBadge | null>(null);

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
  const users = useQuery({
    queryKey: ['admin-users-for-badges'],
    queryFn: async () => (await api<{ items: AdminUser[] }>('/api/v1/admin/staff?limit=100')).items,
    enabled: canManageBadges && capabilities.data?.badgeEnabled === true,
  });
  const badges = useQuery({
    queryKey: ['staff-badges', selectedUserId],
    queryFn: () => api<BadgeRecord[]>(`/api/v1/admin/users/${selectedUserId}/badges`),
    enabled: Boolean(selectedUserId && canManageBadges && capabilities.data?.badgeEnabled),
  });

  useEffect(() => {
    if (!selectedUserId && users.data?.[0]) setSelectedUserId(users.data[0].id);
  }, [selectedUserId, users.data]);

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

  const issueBadge = useMutation({
    mutationFn: (input: { userId: string; label: string; pin: string; expiresAt?: string }) =>
      api<IssuedBadge>(`/api/v1/admin/users/${input.userId}/badges`, {
        method: 'POST',
        body: JSON.stringify({
          label: input.label,
          pin: input.pin,
          ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
        }),
      }),
    onSuccess: async (badge) => {
      setError('');
      setNotice('Badge issued. Print or save it now; its credential is shown only once.');
      setIssuedBadge(badge);
      await client.invalidateQueries({ queryKey: ['staff-badges', badge.userId] });
    },
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Badge issuance failed.'),
  });

  const revokeBadge = useMutation({
    mutationFn: (id: string) => api(`/api/v1/admin/badges/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Badge revoked immediately.');
      await client.invalidateQueries({ queryKey: ['staff-badges', selectedUserId] });
    },
    onError: (reason) =>
      setError(reason instanceof Error ? reason.message : 'Could not revoke badge.'),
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
          <p>Manage passkeys and revocable credentials for shared staff terminals.</p>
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

        {canManageBadges ? (
          <section className="staff-panel security-badges">
            <div className="panel-heading">
              <div>
                <h2>Shared-terminal badges</h2>
                <p>Issue a QR badge protected by a separate six-digit PIN.</p>
              </div>
            </div>
            {capabilities.data?.badgeEnabled ? (
              <>
                <form
                  className="compact-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const expires = String(form.get('expiresAt') ?? '');
                    issueBadge.mutate({
                      userId: String(form.get('userId') ?? ''),
                      label: String(form.get('label') ?? ''),
                      pin: String(form.get('pin') ?? ''),
                      ...(expires ? { expiresAt: new Date(expires).toISOString() } : {}),
                    });
                  }}
                >
                  <label>
                    Staff member
                    <select
                      name="userId"
                      value={selectedUserId}
                      onChange={(event) => setSelectedUserId(event.currentTarget.value)}
                      required
                    >
                      {(users.data ?? []).map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name} · {entry.email}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Badge label
                    <input name="label" placeholder="Lobby tablet badge" maxLength={80} required />
                  </label>
                  <label>
                    Six-digit PIN
                    <input
                      name="pin"
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                  <label>
                    Expires (optional)
                    <input name="expiresAt" type="datetime-local" />
                  </label>
                  <button disabled={issueBadge.isPending || !selectedUserId}>Issue badge</button>
                </form>
                <ul className="security-credential-list">
                  {(badges.data ?? []).map((badge) => (
                    <li key={badge.id}>
                      <div>
                        <strong>{badge.label}</strong>
                        <span>
                          {badge.revokedAt
                            ? 'Revoked'
                            : badge.expiresAt
                              ? `Expires ${formatDate(badge.expiresAt)}`
                              : 'No expiry'}
                          {badge.lastUsedAt ? ` · Last used ${formatDate(badge.lastUsedAt)}` : ''}
                        </span>
                      </div>
                      {!badge.revokedAt ? (
                        <button
                          className="danger-link"
                          onClick={() => revokeBadge.mutate(badge.id)}
                        >
                          Revoke
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="panel-empty">
                Badge authentication is disabled. Set <code>STAFF_BADGE_AUTH_ENABLED=true</code>{' '}
                after reviewing the shared-device policy.
              </p>
            )}
          </section>
        ) : null}
      </div>

      {issuedBadge ? (
        <section className="staff-panel issued-badge" aria-label="Newly issued staff badge">
          <div>
            <span className="staff-eyebrow">Shown once</span>
            <h2>{issuedBadge.label}</h2>
            <p>
              Print this QR code and deliver the PIN separately. Do not place the PIN on the badge.
            </p>
            <code>{issuedBadge.credential}</code>
            <div className="issued-badge__actions">
              <button onClick={() => void navigator.clipboard.writeText(issuedBadge.credential)}>
                Copy credential
              </button>
              <button onClick={() => window.print()}>Print badge</button>
              <button className="danger-link" onClick={() => setIssuedBadge(null)}>
                Hide
              </button>
            </div>
          </div>
          <img
            src={issuedBadge.qrCodeDataUrl}
            width="240"
            height="240"
            alt={`QR credential for ${issuedBadge.label}`}
          />
        </section>
      ) : null}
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
