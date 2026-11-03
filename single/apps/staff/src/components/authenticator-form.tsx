import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';

export type AuthenticatorEnrollment = { secret: string; provisioningUri: string };

export function AuthenticatorForm({
  account,
  enrollment,
  busy,
  error,
  onSubmit,
  onBack,
  embedded = false,
}: {
  account: string;
  enrollment?: AuthenticatorEnrollment | null;
  busy: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  embedded?: boolean;
}) {
  const [qr, setQr] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setQr('');
    setQrFailed(false);
    if (enrollment) {
      void QRCode.toDataURL(enrollment.provisioningUri, { width: 256, margin: 4 }).then(
        (value) => {
          if (active) setQr(value);
        },
        () => {
          if (active) setQrFailed(true);
        },
      );
    }
    return () => {
      active = false;
    };
  }, [enrollment]);

  return (
    <form
      className="staff-login-form staff-mfa-form"
      aria-label="Staff authenticator verification"
      onSubmit={onSubmit}
    >
      {embedded ? (
        <p className="staff-mfa-account">{account}</p>
      ) : (
        <header>
          <span className="auth-kicker">Step 2 · Account security</span>
          <h2>{enrollment ? 'Set up your authenticator' : 'Verify your identity'}</h2>
          <p className="staff-mfa-account">{account}</p>
        </header>
      )}
      {!embedded && (
        <p>
          {enrollment
            ? 'Scan this QR code with your authenticator app, then enter its six-digit code.'
            : 'Enter the current code for this HotelQR account, or an unused recovery code.'}
        </p>
      )}
      {enrollment ? (
        <div className="staff-auth-enrollment">
          {qr ? (
            <img
              src={qr}
              width={256}
              height={256}
              alt="Scan to add your HotelQR staff account to your authenticator"
            />
          ) : (
            <p role="status">
              {qrFailed
                ? 'QR code unavailable. Enter the setup key manually below.'
                : 'Preparing your QR code…'}
            </p>
          )}
          <a href={enrollment.provisioningUri}>Open in authenticator on this device</a>
          <details open={qrFailed}>
            <summary>Can’t scan? Enter the setup key manually</summary>
            <code>{enrollment.secret}</code>
          </details>
        </div>
      ) : null}
      <label className="staff-auth-field">
        <span>
          {enrollment ? 'Six-digit authenticator code' : 'Authenticator or recovery code'}
        </span>
        <input
          key={enrollment ? 'enrollment' : 'challenge'}
          name="mfaCode"
          autoComplete="one-time-code"
          inputMode={enrollment ? 'numeric' : 'text'}
          autoCapitalize="characters"
          spellCheck={false}
          pattern={
            enrollment
              ? '[0-9]{6}'
              : '(?:[0-9]{6}|[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4})'
          }
          minLength={6}
          maxLength={enrollment ? 6 : 14}
          placeholder={enrollment ? '000000' : '000000 or recovery code'}
          required
          autoFocus
          aria-describedby="staff-mfa-help"
          aria-invalid={Boolean(error)}
        />
      </label>
      <p id="staff-mfa-help" className="staff-mfa-help">
        Codes change every 30 seconds. If a code is rejected, check the account selected in your app
        and enable automatic date and time on your phone. Repeated failures temporarily lock
        sign-in.
      </p>
      {error ? (
        <p className="staff-auth-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="staff-auth-submit" type="submit" disabled={busy}>
        {busy ? 'Verifying…' : enrollment ? 'Confirm authenticator' : 'Verify and sign in'}
        <span aria-hidden="true">→</span>
      </button>
      <button className="staff-auth-method" type="button" disabled={busy} onClick={onBack}>
        Back to sign in
      </button>
    </form>
  );
}
