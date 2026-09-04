import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { saveSession } from '../lib/auth.js';
import type { StaffIdentity } from '../lib/auth.js';

export const Route = createFileRoute('/sso/callback')({
  validateSearch: (search: Record<string, unknown>) => ({
    code: typeof search.code === 'string' ? search.code : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  component: SsoCallbackPage,
});

function SsoCallbackPage() {
  const navigate = useNavigate();
  const { code, error: providerError } = Route.useSearch();
  const [error, setError] = useState(
    providerError ? `SSO provider returned: ${providerError}` : '',
  );

  useEffect(() => {
    if (!code || providerError) {
      if (!providerError) setError('The SSO response is incomplete. Start again from sign in.');
      return;
    }
    void fetch('/api/v1/auth/sso/exchange', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    })
      .then(async (response) => {
        const body = (await response.json()) as {
          accessToken?: string;
          refreshToken?: string;
          user?: StaffIdentity;
          error?: { message?: string };
        };
        if (!response.ok || !body.accessToken || !body.refreshToken || !body.user) {
          throw new Error(body.error?.message ?? 'SSO sign-in failed');
        }
        saveSession({
          accessToken: body.accessToken,
          refreshToken: body.refreshToken,
          user: body.user,
        });
        await navigate({ to: '/' });
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'SSO sign-in failed'));
  }, [code, navigate, providerError]);

  return (
    <div className="auth-shell">
      <div className="auth-card" aria-live="polite">
        <span className="staff-eyebrow">Company identity</span>
        <h1>Completing sign-in</h1>
        {error ? (
          <>
            <p className="form-error" role="alert">
              {error}
            </p>
            <a href="/staff/login">Return to sign in</a>
          </>
        ) : (
          <p>Verifying your one-time SSO response…</p>
        )}
      </div>
    </div>
  );
}
