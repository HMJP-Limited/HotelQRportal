import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';

export const Route = createFileRoute('/activate')({ component: ActivatePage });

interface CredentialContext {
  purpose: 'invite' | 'reset';
  email: string;
  name: string;
  expiresAt: string;
  hotelName: string;
}

function ActivatePage() {
  const token =
    typeof window === 'undefined'
      ? ''
      : (new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  const [context, setContext] = useState<CredentialContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      setError('This credential link is incomplete. Ask your administrator for a new link.');
      setLoading(false);
      return;
    }
    void fetch('/api/v1/auth/credentials/inspect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        const body = (await response.json()) as CredentialContext & {
          error?: { message?: string };
        };
        if (!response.ok) throw new Error(body.error?.message ?? 'Credential link is invalid.');
        setContext(body);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : 'Credential link is invalid.'),
      )
      .finally(() => setLoading(false));
  }, [token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    const confirmation = String(form.get('confirmation') ?? '');
    if (password !== confirmation) {
      setError('Passwords do not match.');
      setSubmitting(false);
      return;
    }
    try {
      const response = await fetch('/api/v1/auth/credentials/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const body = (await response.json()) as {
        mfaEnrollmentRequired?: boolean;
        error?: { message?: string };
      };
      if (!response.ok) throw new Error(body.error?.message ?? 'Could not set the password.');
      setMfaRequired(Boolean(body.mfaEnrollmentRequired));
      setComplete(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not set the password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="staff-activation">
      <header>
        <span className="staff-auth__brand">
          <span aria-hidden="true">HQ</span>
          <strong>{context?.hotelName ?? 'HotelQR'}</strong>
          <small>Staff access</small>
        </span>
      </header>
      <section className="staff-activation__card">
        {loading ? (
          <p role="status">Checking your secure link…</p>
        ) : complete ? (
          <div className="staff-activation__complete">
            <span aria-hidden="true">✓</span>
            <p className="staff-eyebrow">Access ready</p>
            <h1>{context?.purpose === 'invite' ? 'Welcome to the team.' : 'Password updated.'}</h1>
            <p>
              {mfaRequired
                ? 'Your role requires an authenticator. Sign in to complete the guided enrollment.'
                : 'Sign in with your email address and new password.'}
            </p>
            <Link to="/login" className="staff-activation__primary">
              Continue to sign in <span aria-hidden="true">→</span>
            </Link>
          </div>
        ) : context ? (
          <>
            <p className="staff-eyebrow">
              {context.purpose === 'invite' ? 'Staff invitation' : 'Secure password recovery'}
            </p>
            <h1>
              {context.purpose === 'invite' ? `Hello, ${context.name}.` : 'Choose a new password.'}
            </h1>
            <p>
              {context.purpose === 'invite'
                ? `Create the password for ${context.email}. This link works once.`
                : `Resetting ${context.email} will keep all previous sessions signed out.`}
            </p>
            <form onSubmit={submit}>
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  required
                />
              </label>
              <label>
                Confirm password
                <input
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  required
                />
              </label>
              <p className="staff-activation__guidance">
                Use at least 12 characters. A memorable multi-word passphrase works well.
              </p>
              {error ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}
              <button className="staff-activation__primary" disabled={submitting}>
                {submitting ? 'Securing account…' : 'Set password'}
                <span aria-hidden="true">→</span>
              </button>
            </form>
          </>
        ) : (
          <div className="staff-activation__invalid">
            <p className="staff-eyebrow">Link unavailable</p>
            <h1>Ask for a new secure link.</h1>
            <p>{error}</p>
            <Link to="/login">Return to sign in</Link>
          </div>
        )}
      </section>
      <footer>Private staff access · Do not forward credential links</footer>
    </main>
  );
}
