import { StaffPhoneNumberSchema } from '@hotelqr/contracts';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { createFileRoute, Link, useRouterState } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuthPresentation, isAuthDesign } from '../lib/auth-presentation.js';
import { AuthDesignFrame } from '../components/auth-design-frame.js';

export const Route = createFileRoute('/activate')({ component: ActivatePage });

interface CredentialContext {
  purpose: 'invite' | 'reset' | 'pin';
  badgePinRequired?: boolean;
  email: string;
  name: string;
  expiresAt: string;
  hotelName: string;
  profile?: {
    employeeNumber: string | null;
    department: string | null;
    jobTitle: string | null;
    departments: string[];
    jobTitles: string[];
  };
}

const inspectionFailure = 'We couldn’t check this link. Please reopen it and try again.';
const completionFailure =
  'We couldn’t confirm your changes were saved. Check your connection and try again.';

async function credentialResponse<T>(response: Response, fallback: string): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.error?.message;
    if (typeof message === 'string' && message.trim()) throw new Error(message);
    if (response.status === 429)
      throw new Error('Too many attempts. Wait a few minutes and try again.');
    if (response.status === 403)
      throw new Error(
        'The request was blocked. Please try again or contact your hotel administrator.',
      );
    throw new Error(fallback);
  }
  if (!body || typeof body !== 'object') throw new Error(fallback);
  return body as T;
}

function ActivationPassword({ name, label }: { name: 'password' | 'confirmation'; label: string }) {
  const [visible, setVisible] = useState(false);
  const id = 'activation-' + name;
  const action = visible ? 'Hide' : 'Show';
  return (
    <div className="staff-activation__password">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          spellCheck={false}
          autoCapitalize="none"
          minLength={12}
          maxLength={256}
          required
        />
        <button
          type="button"
          aria-controls={id}
          aria-label={
            action + (name === 'confirmation' ? ' password confirmation' : ' new password')
          }
          onClick={() => setVisible((value) => !value)}
        >
          {action}
        </button>
      </div>
    </div>
  );
}

function ActivatePage() {
  const presentation = useAuthPresentation();
  const hash = useRouterState({ select: (state) => state.location.hash });
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token') ?? '';
  const [context, setContext] = useState<CredentialContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [invalidLink, setInvalidLink] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setContext(null);
    setInvalidLink(!token);
    setComplete(false);
    setMfaRequired(false);
    setError('');
    setLoading(true);
    if (!token) {
      setError('This credential link is incomplete. Ask your administrator for a new link.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void fetch('/api/v1/auth/credentials/inspect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!controller.signal.aborted) setInvalidLink([400, 401, 410].includes(response.status));
        const body = await credentialResponse<CredentialContext>(response, inspectionFailure);
        if (body.purpose !== 'invite' && body.purpose !== 'reset' && body.purpose !== 'pin')
          throw new Error(inspectionFailure);
        if (!controller.signal.aborted) setContext(body);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error && !(reason instanceof TypeError)
              ? reason.message
              : inspectionFailure,
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token]);

  const pinOnly = context?.purpose === 'pin';
  const needsPin = pinOnly || context?.badgePinRequired;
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
      const badgePin = String(form.get('badgePin') ?? '');
      if (needsPin && badgePin !== form.get('confirmPin'))
        throw new Error('Badge PINs do not match.');
      const phone = String(form.get('phoneNumber') ?? '').trim();
      const parsed = phone ? StaffPhoneNumberSchema.safeParse(phone) : undefined;
      if (parsed && !parsed.success) throw new Error(parsed.error.issues[0]?.message);
      const response = await fetch(
        pinOnly ? '/api/v1/auth/credentials/badge-pin' : '/api/v1/auth/credentials/complete',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            token,
            ...(!pinOnly ? { password } : {}),
            ...(needsPin ? { badgePin } : {}),
            ...(context?.purpose === 'invite' && context.profile
              ? {
                  profile: {
                    name: String(form.get('name') ?? '').trim(),
                    phoneNumber: parsed?.data,
                    employeeNumber: String(form.get('employeeNumber') ?? '').trim() || undefined,
                    department: String(form.get('department') ?? '') || undefined,
                    jobTitle: String(form.get('jobTitle') ?? '') || undefined,
                  },
                }
              : {}),
          }),
        },
      );
      const body = await credentialResponse<{
        completed: boolean;
        awaitingAssignment?: boolean;
        mfaEnrollmentRequired?: boolean;
      }>(response, completionFailure);
      if (body.completed !== true) throw new Error(completionFailure);
      setMfaRequired(Boolean(body.mfaEnrollmentRequired));
      setWaiting(!!body.awaitingAssignment);
      setComplete(true);
    } catch (reason) {
      setError(
        reason instanceof Error && !(reason instanceof TypeError)
          ? reason.message
          : completionFailure,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const card = (
    <section className="staff-activation__card">
      {loading || presentation.isLoading ? (
        <LoadingSkeleton label="Checking your secure link…" />
      ) : complete ? (
        <div className="staff-activation__complete">
          <span aria-hidden="true">✓</span>
          <p className="staff-eyebrow">{waiting ? 'Account ready' : 'Access ready'}</p>
          <h1>
            {pinOnly
              ? 'Badge PIN saved.'
              : context?.purpose === 'invite'
                ? 'Welcome to the team.'
                : 'Password updated.'}
          </h1>
          <p>
            {pinOnly
              ? 'Use your issued staff ID and new PIN to sign in. If you need a card, contact your administrator.'
              : waiting
                ? 'Your password is set. Your hotel administrator needs to assign your outlet and role before you can sign in.'
                : mfaRequired
                  ? 'Your role requires an authenticator. Sign in to complete the guided enrollment.'
                  : 'Sign in with your email address and new password.'}
          </p>
          {!waiting && (
            <Link to="/login" className="staff-activation__primary">
              Continue to sign in <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
      ) : context ? (
        <>
          <p className="staff-eyebrow">
            {pinOnly
              ? 'Staff badge'
              : context.purpose === 'invite'
                ? 'Staff invitation'
                : 'Secure password recovery'}
          </p>
          <h1>
            {pinOnly
              ? 'Choose your badge PIN'
              : context.purpose === 'invite'
                ? `Hello, ${context.name}.`
                : 'Choose a new password.'}
          </h1>
          <p>
            {pinOnly
              ? 'This sets the PIN for your staff cards. Your password and saved POS profiles stay the same.'
              : context.purpose === 'invite'
                ? `Create the password for ${context.email}. This link works once.`
                : `Resetting ${context.email} will keep all previous sessions signed out.`}
          </p>
          <form onSubmit={submit} key={token}>
            {context.purpose === 'invite' && context.profile ? (
              <>
                <label>
                  Full name
                  <input
                    name="name"
                    autoComplete="name"
                    defaultValue={context.name}
                    required
                    maxLength={160}
                  />
                </label>
                <label>
                  Phone number (optional)
                  <input
                    type="tel"
                    name="phoneNumber"
                    autoComplete="tel"
                    maxLength={40}
                    placeholder="0801 234 5678 or +234 801 234 5678"
                  />
                </label>
                <label>
                  Employee number{!context.profile.employeeNumber && ' (if issued)'}
                  <input
                    name="employeeNumber"
                    maxLength={80}
                    defaultValue={context.profile.employeeNumber ?? ''}
                    readOnly={Boolean(context.profile.employeeNumber)}
                  />
                </label>
                {(
                  [
                    ['Department', 'department', context.profile.departments],
                    ['Job title', 'jobTitle', context.profile.jobTitles],
                  ] as const
                ).map(([label, key, options]) => (
                  <label key={key}>
                    {label}
                    {context.profile![key] ? (
                      <input readOnly value={context.profile![key] ?? ''} />
                    ) : (
                      <select name={key} defaultValue="">
                        <option value="">Select if known</option>
                        {options.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    )}
                  </label>
                ))}
              </>
            ) : null}

            {!pinOnly && (
              <>
                {' '}
                <ActivationPassword name="password" label="New password" />
                <ActivationPassword name="confirmation" label="Confirm password" />
                <p className="staff-activation__guidance">
                  Use at least 12 characters. A memorable multi-word passphrase works well.
                </p>
              </>
            )}
            {needsPin && (
              <>
                <label>
                  Six-digit badge PIN
                  <input
                    name="badgePin"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <label>
                  Confirm badge PIN
                  <input
                    name="confirmPin"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <p className="staff-activation__guidance">
                  Choose six private digits. Avoid repeated or sequential numbers. Never write your
                  PIN on your ID.
                </p>
              </>
            )}
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <button className="staff-activation__primary" disabled={submitting}>
              {submitting
                ? 'Securing account…'
                : pinOnly
                  ? 'Set badge PIN'
                  : needsPin
                    ? 'Set password and badge PIN'
                    : 'Set password'}
              <span aria-hidden="true">→</span>
            </button>
          </form>
        </>
      ) : (
        <div className="staff-activation__invalid">
          <p className="staff-eyebrow">Link unavailable</p>
          <h1>{invalidLink ? 'Ask for a new secure link.' : 'Couldn’t open this link.'}</h1>
          <p>{error}</p>
          <Link to="/login">Return to sign in</Link>
        </div>
      )}
    </section>
  );
  if (isAuthDesign(presentation.theme))
    return (
      <AuthDesignFrame
        theme={presentation.theme}
        hotelName={context?.hotelName ?? presentation.hotelName}
        title="Staff account access"
        description=""
        kicker="Staff access"
        stage="activation"
        contentOwnsHeading
      >
        {card}
      </AuthDesignFrame>
    );
  return (
    <main className="staff-activation">
      <header>
        <span className="staff-auth__brand">
          <HotelLogo hotelName={presentation.hotelName} />
        </span>
      </header>
      {card}
      <footer>Private staff access · Do not forward credential links</footer>
    </main>
  );
}
