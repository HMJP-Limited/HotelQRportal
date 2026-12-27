import { OwnerPasskeys } from './passkeys.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock3, KeyRound, LogOut, Monitor, ShieldCheck } from 'lucide-react';
import { ChangeStaffPasswordSchema } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { clearOwnerSession, ownerIdentity } from '../auth.js';
import { AdminDialog } from './dialog.js';
import { PolicyCard } from './policy-ui.js';
import { useSettingsGuard } from './settings-studio.js';
import {
  AccessPage,
  AccessMetric,
  AccessState,
  AccessNotice,
  accessDate,
  useAccessMutation,
  type AccessNavigation,
} from './access-ui.js';
type Session = {
  id: string;
  familyId: string;
  createdAt: string;
  expiresAt: string;
  mfaAt: string | null;
};
export function OwnerAccountSecurity({ navigate }: { navigate?: AccessNavigation }) {
  const identity = ownerIdentity();
  const [error, setError] = useState(''),
    [dirty, setDirty] = useState(false),
    [confirm, setConfirm] = useState(false);
  const sessions = useQuery({
    queryKey: ['owner-security-sessions'],
    queryFn: () => ownerApi<Session[]>('/api/v1/auth/sessions'),
  });
  const action = useAccessMutation(
    (input: { path: string; body?: unknown; method: string }) =>
      ownerApi(input.path, {
        method: input.method,
        body: input.body ? JSON.stringify(input.body) : undefined,
      }),
    () => {
      setDirty(false);
      setTimeout(() => {
        clearOwnerSession();
        window.location.assign('/login');
      }, 0);
    },
  );
  useSettingsGuard(dirty, action.isPending);
  return (
    <AccessPage
      title="Account Security"
      description="Manage your password and review devices signed in to the Hotel Super Admin portal."
      section="access/security"
      navigate={navigate}
    >
      <div className="access-metrics">
        <AccessMetric
          icon={ShieldCheck}
          label="SIGNED-IN ACCOUNT"
          value={identity?.name ?? 'Hotel owner'}
          detail={identity?.email ?? 'Your personal account'}
        />
        <AccessMetric
          icon={Monitor}
          label="ACTIVE SESSIONS"
          value={sessions.data?.length ?? (sessions.isError ? 'Unavailable' : '…')}
          detail="Sessions returned for your account"
        />
      </div>
      <AccessNotice error={error || action.error?.message} />
      <OwnerPasskeys />
      <div className="access-two-column">
        <PolicyCard
          title="Change your password"
          description="Saving a new password signs out this account. Sign in again using the new password."
          icon={KeyRound}
        >
          <form
            className="access-form"
            noValidate
            onChangeCapture={() => {
              setDirty(true);
              setError('');
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (action.isPending) return;
              const form = new FormData(event.currentTarget),
                result = ChangeStaffPasswordSchema.safeParse({
                  currentPassword: form.get('currentPassword'),
                  newPassword: form.get('newPassword'),
                });
              if (!result.success) {
                setError(result.error.issues.map((issue) => issue.message).join(' '));
                return;
              }
              if (form.get('newPassword') !== form.get('confirmPassword')) {
                setError('The new passwords must match');
                return;
              }
              void action.run({
                path: '/api/v1/auth/password/change',
                method: 'POST',
                body: result.data,
              });
            }}
          >
            <fieldset disabled={action.isPending}>
              <legend className="policy-sr-only">Password details</legend>
              <label>
                Current password
                <input
                  type="password"
                  name="currentPassword"
                  autoComplete="current-password"
                  required
                  maxLength={256}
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
                  aria-describedby="owner-password-help"
                />
              </label>
              <p id="owner-password-help" className="policy-field-help">
                Use 12–256 characters. Keep your new password private.
              </p>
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
              <button type="submit">
                {action.isPending ? 'Updating security…' : 'Change password and sign out'}
              </button>
            </fieldset>
          </form>
        </PolicyCard>
        <aside className="access-help">
          <ShieldCheck aria-hidden="true" />
          <h2>Your owner account</h2>
          <p>
            This page manages your own sign-in. Use Staff Management to invite staff, manage their
            roles, reset credentials or suspend access.
          </p>
          <p>
            Your password and authenticator remain the recovery route when corporate staff sign-in
            is unavailable.
          </p>
          <a
            href="/access/staff"
            onClick={(e) => {
              if (navigate && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                navigate('access/staff');
              }
            }}
          >
            Open Staff Management
          </a>
        </aside>
      </div>
      <PolicyCard
        title="Active sessions"
        description="Review session start and expiry times. Sessions with an MFA timestamp completed a second-factor check."
        icon={Monitor}
        actions={
          <button
            type="button"
            className="policy-secondary"
            disabled={sessions.isFetching || action.isPending}
            onClick={() => void sessions.refetch()}
          >
            Refresh sessions
          </button>
        }
      >
        <AccessState
          loading={sessions.isPending}
          error={sessions.error}
          retry={() => void sessions.refetch()}
        />
        {sessions.data && (
          <div className="access-session-grid">
            {sessions.data.map((session) => (
              <article className="access-session" key={session.id}>
                <span className="access-session-icon">
                  <Monitor aria-hidden="true" />
                </span>
                <h3>Session {session.familyId.slice(0, 8)}</h3>
                <span className="access-tag">
                  {session.mfaAt ? 'MFA verified' : 'No MFA timestamp'}
                </span>
                <dl>
                  <div>
                    <dt>Started</dt>
                    <dd>{accessDate(session.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>Expires</dt>
                    <dd>{accessDate(session.expiresAt)}</dd>
                  </div>
                  <div>
                    <dt>MFA check</dt>
                    <dd>{accessDate(session.mfaAt)}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        )}
        {sessions.data?.length === 0 && (
          <AccessState>No active sessions were returned.</AccessState>
        )}
        <div className="access-section-footer">
          <p>Sign out every device, including the session you are using now.</p>
          <button
            className="access-danger"
            type="button"
            disabled={action.isPending}
            onClick={() => setConfirm(true)}
          >
            <LogOut aria-hidden="true" />
            Sign out all devices
          </button>
        </div>
      </PolicyCard>
      {confirm && (
        <AdminDialog
          title="Sign out all devices"
          busy={action.isPending}
          close={() => setConfirm(false)}
        >
          <div className="access-dialog-body">
            <Clock3 aria-hidden="true" />
            <p>
              This ends every session for your account, including this one. You will return to
              sign-in.
            </p>
            {action.error && (
              <p className="form-error" role="alert">
                {action.error.message}
              </p>
            )}
            <div className="access-dialog-actions">
              <button
                type="button"
                className="policy-secondary"
                disabled={action.isPending}
                onClick={() => setConfirm(false)}
              >
                Keep sessions
              </button>
              <button
                type="button"
                disabled={action.isPending}
                onClick={() => void action.run({ path: '/api/v1/auth/sessions', method: 'DELETE' })}
              >
                Confirm sign out
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
    </AccessPage>
  );
}
