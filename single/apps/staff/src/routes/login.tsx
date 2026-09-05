import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SsoStatusSchema } from '@hotelqr/contracts';
import { saveSession } from '../lib/auth.js';
import type { StaffIdentity } from '../lib/auth.js';
import { StaffLocaleSelect, useStaffI18n } from '../lib/i18n.js';

export const Route = createFileRoute('/login')({ component: LoginPage });

function LoginPage() {
  const { t } = useStaffI18n();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [enrollment, setEnrollment] = useState<{ secret: string; provisioningUri: string } | null>(
    null,
  );

  useEffect(() => {
    void fetch('/api/v1/auth/sso/status')
      .then((response) => response.json())
      .then((value) => {
        const parsed = SsoStatusSchema.safeParse(value);
        setSsoEnabled(parsed.success && parsed.data.enabled);
      })
      .catch(() => setSsoEnabled(false));
  }, []);

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <StaffLocaleSelect />
        <span className="staff-eyebrow">{t('login.eyebrow')}</span>
        <h1>{t('login.title')}</h1>
        <p>{t('login.body')}</p>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError('');
            const form = new FormData(event.currentTarget);
            try {
              const email = String(form.get('email') ?? '');
              const password = String(form.get('password') ?? '');
              const mfaCode = String(form.get('mfaCode') ?? '');
              const endpoint = enrollment ? '/api/v1/auth/mfa/confirm' : '/api/v1/auth/login';
              let response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  email,
                  password,
                  ...(mfaCode ? { mfaCode, code: mfaCode } : {}),
                }),
              });
              const body = (await response.json()) as {
                accessToken?: string;
                refreshToken?: string;
                user?: StaffIdentity;
                error?: { code?: string; message?: string };
              };
              if (body.error?.code === 'MFA_ENROLLMENT_REQUIRED') {
                response = await fetch('/api/v1/auth/mfa/enroll', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ email, password }),
                });
                const setup = (await response.json()) as {
                  secret?: string;
                  provisioningUri?: string;
                  error?: { message?: string };
                };
                if (!response.ok || !setup.secret || !setup.provisioningUri) {
                  throw new Error(setup.error?.message ?? t('login.failed'));
                }
                setEnrollment({ secret: setup.secret, provisioningUri: setup.provisioningUri });
                setMfaRequired(true);
                setError(t('login.mfaEnroll'));
                return;
              }
              if (body.error?.code === 'MFA_REQUIRED') {
                setMfaRequired(true);
                setError(t('login.mfaRequired'));
                return;
              }
              if (!response.ok || !body.accessToken || !body.refreshToken || !body.user) {
                throw new Error(body.error?.message ?? t('login.failed'));
              }
              saveSession({
                accessToken: body.accessToken,
                refreshToken: body.refreshToken,
                user: body.user,
              });
              await navigate({ to: '/' });
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : t('login.failed'));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {t('login.email')}
            <input name="email" type="email" autoComplete="username" required />
          </label>
          {enrollment ? (
            <div className="notice-card">
              <p>{t('login.mfaEnroll')}</p>
              <code>{enrollment.secret}</code>
              <a href={enrollment.provisioningUri}>{t('login.mfaOpen')}</a>
            </div>
          ) : null}
          {mfaRequired ? (
            <label>
              {t('login.mfaCode')}
              <input
                name="mfaCode"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </label>
          ) : null}
          <label>
            {t('login.password')}
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy}>
            {busy ? t('login.signingIn') : t('login.signIn')}
          </button>
        </form>
        {ssoEnabled ? (
          <div className="sso-option">
            <span>{t('login.or')}</span>
            <a href="/api/v1/auth/sso/start">{t('login.sso')}</a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
