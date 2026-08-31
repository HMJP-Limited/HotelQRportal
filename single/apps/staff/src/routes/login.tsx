import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { saveSession } from '../lib/auth.js';
import type { StaffIdentity } from '../lib/auth.js';

export const Route = createFileRoute('/login')({ component: LoginPage });

function LoginPage() {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <span className="staff-eyebrow">Hotel operations</span>
        <h1>HotelQR Staff</h1>
        <p>Sign in to manage menus, QR cards, and service.</p>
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
                throw new Error(body.error?.message ?? 'Sign-in failed');
              }
              saveSession({
                accessToken: body.accessToken,
                refreshToken: body.refreshToken,
                user: body.user,
              });
              await navigate({ to: '/' });
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : 'Sign-in failed');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Email
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
