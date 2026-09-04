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
              const response = await fetch('/api/v1/auth/login', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
              });
              const body = (await response.json()) as {
                accessToken?: string;
                refreshToken?: string;
                user?: StaffIdentity;
                error?: { message?: string };
              };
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
