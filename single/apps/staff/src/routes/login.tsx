import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { SsoStatusSchema, StaffSuperAdminSetupStatusSchema } from '@hotelqr/contracts';
import { saveSession } from '../lib/auth.js';
import type { StaffIdentity } from '../lib/auth.js';
import { StaffLocaleSelect, useStaffI18n } from '../lib/i18n.js';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';

export const Route = createFileRoute('/login')({ component: LoginPage });

const authThemes = ['aura', 'scan', 'prompt', 'workspace'] as const;
type AuthTheme = (typeof authThemes)[number];

function isAuthTheme(value: unknown): value is AuthTheme {
  return typeof value === 'string' && authThemes.includes(value as AuthTheme);
}

function previewTheme(): AuthTheme | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('theme');
  return isAuthTheme(value) ? value : null;
}

function LoginPage() {
  const { t } = useStaffI18n();
  const navigate = useNavigate();
  const queryTheme = previewTheme();
  const [theme, setTheme] = useState<AuthTheme>(queryTheme ?? 'aura');
  const [hotelName, setHotelName] = useState('HotelQR');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [passkeyEnabled, setPasskeyEnabled] = useState(false);
  const [badgeEnabled, setBadgeEnabled] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [enrollment, setEnrollment] = useState<{ secret: string; provisioningUri: string } | null>(
    null,
  );

  useEffect(() => {
    void fetch('/api/v1/auth/setup/status', { cache: 'no-store' })
      .then((response) => response.json())
      .then((value) => {
        const parsed = StaffSuperAdminSetupStatusSchema.safeParse(value);
        if (parsed.success && parsed.data.setupAvailable) void navigate({ to: '/setup' });
      })
      .catch(() => undefined);
    void fetch('/api/v1/auth/sso/status')
      .then((response) => response.json())
      .then((value) => {
        const parsed = SsoStatusSchema.safeParse(value);
        if (!parsed.success) return;
        setSsoEnabled(parsed.data.enabled);
        setPasskeyEnabled(parsed.data.passkeyEnabled);
        setBadgeEnabled(parsed.data.badgeEnabled);
        setHotelName(parsed.data.hotelName);
        if (!queryTheme) setTheme(parsed.data.theme);
      })
      .catch(() => setSsoEnabled(false));
  }, [navigate, queryTheme]);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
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
        user?: StaffIdentity;
        recoveryCodes?: string[];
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
        setNotice(t('login.mfaEnroll'));
        return;
      }
      if (body.error?.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
        setNotice(t('login.mfaRequired'));
        return;
      }
      if (!response.ok || !body.accessToken || !body.user) {
        throw new Error(body.error?.message ?? t('login.failed'));
      }
      saveSession({
        accessToken: body.accessToken,
        user: body.user,
      });
      if (body.recoveryCodes?.length) {
        setRecoveryCodes(body.recoveryCodes);
        return;
      }
      await navigate({ to: '/' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('login.failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveLoginResponse = async (response: Response) => {
    const body = (await response.json()) as {
      accessToken?: string;
      user?: StaffIdentity;
      error?: { code?: string; message?: string };
    };
    if (!response.ok || !body.accessToken || !body.user) {
      throw new Error(body.error?.message ?? t('login.failed'));
    }
    saveSession({
      accessToken: body.accessToken,
      user: body.user,
    });
    await navigate({ to: '/' });
  };

  const signInWithPasskey = async () => {
    setBusy(true);
    setError('');
    try {
      if (!browserSupportsWebAuthn()) throw new Error('This browser does not support passkeys.');
      const optionsResponse = await fetch('/api/v1/auth/passkeys/authentication/options', {
        method: 'POST',
      });
      const ceremony = (await optionsResponse.json()) as {
        challengeId?: string;
        options?: Parameters<typeof startAuthentication>[0]['optionsJSON'];
        message?: string;
      };
      if (!optionsResponse.ok || !ceremony.challengeId || !ceremony.options) {
        throw new Error(ceremony.message ?? 'Passkey sign-in is unavailable.');
      }
      const response = await startAuthentication({ optionsJSON: ceremony.options });
      const verification = await fetch('/api/v1/auth/passkeys/authentication/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: ceremony.challengeId, response }),
      });
      await saveLoginResponse(verification);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Passkey sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const signInWithBadge = async (credential: string, pin: string, mfaCode?: string) => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/auth/badge/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ credential, pin, ...(mfaCode ? { mfaCode } : {}) }),
      });
      const copy = response.clone();
      const body = (await copy.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      if (body?.error?.code === 'MFA_REQUIRED') return 'mfa-required' as const;
      await saveLoginResponse(response);
      return 'done' as const;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Badge sign-in failed.');
      return 'error' as const;
    } finally {
      setBusy(false);
    }
  };

  const form = (
    <CredentialForm
      theme={theme}
      busy={busy}
      error={error}
      notice={notice}
      ssoEnabled={ssoEnabled}
      passkeyEnabled={passkeyEnabled}
      badgeEnabled={badgeEnabled}
      mfaRequired={mfaRequired}
      enrollment={enrollment}
      onSubmit={signIn}
      onPasskey={signInWithPasskey}
      onBadge={signInWithBadge}
    />
  );

  if (recoveryCodes) {
    return (
      <RecoveryCodesPanel
        hotelName={hotelName}
        codes={recoveryCodes}
        onContinue={() => void navigate({ to: '/' })}
      />
    );
  }

  return (
    <div className={`staff-auth staff-auth--${theme}`} data-auth-theme={theme}>
      {theme === 'aura' ? <AuraTheme hotelName={hotelName} form={form} /> : null}
      {theme === 'scan' ? <ScanTheme hotelName={hotelName} form={form} /> : null}
      {theme === 'prompt' ? <PromptTheme hotelName={hotelName} form={form} /> : null}
      {theme === 'workspace' ? <WorkspaceTheme hotelName={hotelName} form={form} /> : null}
      <ThemePreview theme={theme} onChange={setTheme} />
    </div>
  );
}

function RecoveryCodesPanel({
  hotelName,
  codes,
  onContinue,
}: {
  hotelName: string;
  codes: string[];
  onContinue: () => void;
}) {
  const content = [`${hotelName} staff recovery codes`, '', ...codes].join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'hotelqr-staff-recovery-codes.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <main className="staff-recovery-codes">
      <section>
        <span className="auth-kicker">MFA is ready</span>
        <h1>Save your recovery codes</h1>
        <p>
          Each code signs you in once if your authenticator is unavailable. They will not be shown
          again. Store them in a password manager, not on a shared terminal.
        </p>
        <div className="staff-recovery-codes__list" aria-label="One-time recovery codes">
          {codes.map((code) => (
            <code key={code}>{code}</code>
          ))}
        </div>
        <div className="staff-recovery-codes__actions">
          <button onClick={() => void navigator.clipboard.writeText(content)}>Copy all</button>
          <button onClick={download}>Download</button>
        </div>
        <button className="staff-auth-submit" onClick={onContinue}>
          I have stored these safely <span aria-hidden="true">→</span>
        </button>
      </section>
    </main>
  );
}

function Brand({ hotelName }: { hotelName: string }) {
  return (
    <span className="staff-auth__brand">
      <span aria-hidden="true">HQ</span>
      <strong>{hotelName}</strong>
      <small>Staff</small>
    </span>
  );
}

function UtilityBar({ hotelName }: { hotelName: string }) {
  return (
    <header className="staff-auth__utility">
      <Brand hotelName={hotelName} />
      <StaffLocaleSelect />
    </header>
  );
}

function AuraTheme({ hotelName, form }: { hotelName: string; form: React.ReactNode }) {
  return (
    <main className="auth-aura">
      <UtilityBar hotelName={hotelName} />
      <section className="auth-aura__main">
        <div className="auth-aura__copy">
          <span className="auth-presence">Secure staff access</span>
          <h1>
            Your shift is <span>one sign-in away.</span>
          </h1>
          <p>Enter the workspace assigned to your role and property.</p>
        </div>
        <div className="auth-aura__dock">{form}</div>
      </section>
      <footer className="staff-auth__footer">
        <span>Device-bound session protection</span>
        <span>Managers require a second factor</span>
      </footer>
    </main>
  );
}

function ScanTheme({ hotelName, form }: { hotelName: string; form: React.ReactNode }) {
  return (
    <main className="auth-scan">
      <section className="auth-scan__field" aria-hidden="true">
        <div className="auth-scan__top">
          <Brand hotelName={hotelName} />
          <span className="auth-device-state">Shared terminal ready</span>
        </div>
        <div className="auth-scan__target">
          <span className="auth-scan__corners" />
          <span className="auth-scan__pulse">HQ</span>
          <span className="auth-scan__line" />
        </div>
        <div className="auth-scan__privacy">Session closes securely when you sign out</div>
      </section>
      <section className="auth-scan__panel">
        <div className="auth-scan__locale">
          <StaffLocaleSelect />
        </div>
        <span className="auth-kicker">Shared-device sign-in</span>
        <h1>
          Check in.
          <br />
          Start shift.
        </h1>
        <p>Use your staff account. This device will not remember your credentials.</p>
        {form}
      </section>
    </main>
  );
}

function PromptTheme({ hotelName, form }: { hotelName: string; form: React.ReactNode }) {
  return (
    <main className="auth-prompt">
      <UtilityBar hotelName={hotelName} />
      <section className="auth-prompt__main">
        <span className="auth-kicker">01 / Identify</span>
        <h1>
          Let’s find your <em>work account.</em>
        </h1>
        {form}
      </section>
      <footer className="staff-auth__footer">
        <span>One question at a time</span>
        <span>Secure access help</span>
      </footer>
    </main>
  );
}

function WorkspaceTheme({ hotelName, form }: { hotelName: string; form: React.ReactNode }) {
  return (
    <main className="auth-workspace">
      <section className="auth-workspace__access">
        <UtilityBar hotelName={hotelName} />
        <div className="auth-workspace__copy">
          <span className="auth-kicker">Welcome back</span>
          <h1>Your floor is ready.</h1>
          <p>Sign in and open the workspace prepared for your role.</p>
          {form}
        </div>
        <footer>Managed access · Role-based workspace</footer>
      </section>
      <section className="auth-workspace__preview" aria-hidden="true">
        <div className="workspace-caption">
          <span>Opening into</span>
          <strong>Evening service workspace</strong>
        </div>
        <div className="workspace-stack">
          <div className="workspace-card workspace-card--back" />
          <div className="workspace-card workspace-card--middle" />
          <div className="workspace-card workspace-card--front">
            <header>
              <span>Live service</span>
              <time>18:42</time>
            </header>
            <h2>Good evening.</h2>
            <p>Two guest requests need attention.</p>
            <div className="workspace-request">
              <b>312</b>
              <span>Extra towels</span>
              <small>2 min</small>
            </div>
            <div className="workspace-request">
              <b>507</b>
              <span>Tray collection</span>
              <small>5 min</small>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

interface CredentialFormProps {
  theme: AuthTheme;
  busy: boolean;
  error: string;
  notice: string;
  ssoEnabled: boolean;
  passkeyEnabled: boolean;
  badgeEnabled: boolean;
  mfaRequired: boolean;
  enrollment: { secret: string; provisioningUri: string } | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onPasskey: () => Promise<void>;
  onBadge: (
    credential: string,
    pin: string,
    mfaCode?: string,
  ) => Promise<'mfa-required' | 'done' | 'error'>;
}

function CredentialForm({
  theme,
  busy,
  error,
  notice,
  ssoEnabled,
  passkeyEnabled,
  badgeEnabled,
  mfaRequired,
  enrollment,
  onSubmit,
  onPasskey,
  onBadge,
}: CredentialFormProps) {
  const { t } = useStaffI18n();
  const progressive = theme === 'prompt';
  const [identified, setIdentified] = useState(!progressive);
  const [method, setMethod] = useState<'password' | 'badge'>(
    theme === 'scan' && badgeEnabled ? 'badge' : 'password',
  );

  useEffect(() => {
    setIdentified(!progressive);
    setMethod(theme === 'scan' && badgeEnabled ? 'badge' : 'password');
  }, [badgeEnabled, progressive, theme]);

  const advance = (event: React.MouseEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form;
    const email = form?.elements.namedItem('email');
    if (email instanceof HTMLInputElement && email.reportValidity()) setIdentified(true);
  };

  if (method === 'badge') {
    return (
      <BadgeLoginForm
        busy={busy}
        error={error}
        onSubmit={onBadge}
        usePassword={() => setMethod('password')}
      />
    );
  }

  return (
    <form className="staff-login-form" onSubmit={onSubmit} aria-label="Staff sign in">
      {passkeyEnabled ? (
        <button className="staff-auth-passkey" type="button" disabled={busy} onClick={onPasskey}>
          <span className="staff-auth-passkey__glyph" aria-hidden="true">
            ◎
          </span>
          <span>
            Continue with passkey<small>Face, fingerprint, or device PIN</small>
          </span>
          <span aria-hidden="true">↗</span>
        </button>
      ) : null}
      {passkeyEnabled ? (
        <span className="staff-auth-divider">or use your staff account</span>
      ) : null}
      <label className="staff-auth-field staff-auth-field--email">
        <span>{t('login.email')}</span>
        <input
          name="email"
          type="email"
          autoComplete="username"
          placeholder={progressive ? 'name@hotel.com or staff ID' : 'name@hotel.com'}
          required
        />
      </label>

      {progressive && !identified ? (
        <button className="staff-auth-next" type="button" onClick={advance}>
          Continue <span aria-hidden="true">→</span>
        </button>
      ) : (
        <div className="staff-auth-credentials">
          <label className="staff-auth-field">
            <span>{t('login.password')}</span>
            <input name="password" type="password" autoComplete="current-password" required />
          </label>

          {enrollment ? (
            <div className="staff-auth-enrollment">
              <p>{t('login.mfaEnroll')}</p>
              <code>{enrollment.secret}</code>
              <a href={enrollment.provisioningUri}>{t('login.mfaOpen')}</a>
            </div>
          ) : null}

          {mfaRequired ? (
            <label className="staff-auth-field">
              <span>{t('login.mfaCode')}</span>
              <input
                name="mfaCode"
                inputMode="text"
                autoComplete="one-time-code"
                pattern="(?:[0-9]{6}|[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4})"
                maxLength={14}
                placeholder="000000 or recovery code"
                required
              />
            </label>
          ) : null}

          {notice ? <p className="staff-auth-notice">{notice}</p> : null}
          {error ? (
            <p className="staff-auth-error" role="alert">
              {error}
            </p>
          ) : null}

          <button className="staff-auth-submit" type="submit" disabled={busy}>
            <span>{busy ? t('login.signingIn') : t('login.signIn')}</span>
            <span aria-hidden="true">↗</span>
          </button>
        </div>
      )}

      {ssoEnabled ? (
        <a className="staff-auth-sso" href="/api/v1/auth/sso/start">
          {t('login.sso')} <span aria-hidden="true">→</span>
        </a>
      ) : null}

      {badgeEnabled && theme === 'scan' ? (
        <button className="staff-auth-method" type="button" onClick={() => setMethod('badge')}>
          Use staff badge and PIN <span aria-hidden="true">→</span>
        </button>
      ) : null}

      <p className="staff-auth-security">
        <span aria-hidden="true">●</span> Encrypted session · Role-based access
      </p>
    </form>
  );
}

function BadgeLoginForm({
  busy,
  error,
  onSubmit,
  usePassword,
}: {
  busy: boolean;
  error: string;
  onSubmit: CredentialFormProps['onBadge'];
  usePassword: () => void;
}) {
  const [credential, setCredential] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState('');
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!scanning || !video) return;
    let cancelled = false;
    let timer = 0;
    let stream: MediaStream | null = null;
    const Detector = (
      window as unknown as {
        BarcodeDetector?: new (options: { formats: string[] }) => {
          detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;
    if (!Detector) {
      setScanNotice(
        'Camera scanning is not supported here. Use a USB scanner or enter the badge code.',
      );
      setScanning(false);
      return;
    }
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(async (media) => {
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        video.srcObject = media;
        await video.play();
        const detector = new Detector({ formats: ['qr_code'] });
        timer = window.setInterval(() => {
          void detector
            .detect(video)
            .then((codes) => {
              const value = codes.find((code) =>
                code.rawValue?.startsWith('hqr_badge_v1_'),
              )?.rawValue;
              if (!value) return;
              setCredential(value);
              setScanNotice('Badge captured. Enter your six-digit PIN.');
              setScanning(false);
            })
            .catch(() => undefined);
        }, 350);
      })
      .catch(() => {
        setScanNotice('Camera access was not granted. Use a USB scanner or enter the badge code.');
        setScanning(false);
      });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
  }, [scanning, video]);

  return (
    <form
      className="staff-login-form staff-badge-form"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const result = await onSubmit(
          credential,
          String(form.get('pin') ?? ''),
          String(form.get('mfaCode') ?? '') || undefined,
        );
        if (result === 'mfa-required') setNeedsMfa(true);
      }}
    >
      <div className={`staff-badge-capture${scanning ? ' is-scanning' : ''}`}>
        <video ref={setVideo} muted playsInline aria-label="Staff badge camera preview" />
        <button type="button" onClick={() => setScanning((value) => !value)}>
          {scanning ? 'Stop camera' : credential ? 'Scan again' : 'Scan staff badge'}
        </button>
      </div>
      <label className="staff-auth-field">
        <span>Badge code</span>
        <input
          value={credential}
          onChange={(event) => setCredential(event.currentTarget.value.trim())}
          type="password"
          autoComplete="off"
          placeholder="Scan or enter badge code"
          required
        />
      </label>
      <label className="staff-auth-field">
        <span>Six-digit staff PIN</span>
        <input
          name="pin"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{6}"
          maxLength={6}
          placeholder="000000"
          required
        />
      </label>
      {needsMfa ? (
        <label className="staff-auth-field">
          <span>Authenticator code</span>
          <input
            name="mfaCode"
            inputMode="text"
            autoComplete="one-time-code"
            pattern="(?:[0-9]{6}|[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4})"
            maxLength={14}
            placeholder="000000 or recovery code"
            required
          />
        </label>
      ) : null}
      {scanNotice ? <p className="staff-auth-notice">{scanNotice}</p> : null}
      {error ? (
        <p className="staff-auth-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="staff-auth-submit" type="submit" disabled={busy}>
        <span>{busy ? 'Checking badge…' : 'Start shift'}</span>
        <span aria-hidden="true">↗</span>
      </button>
      <button className="staff-auth-method" type="button" onClick={usePassword}>
        Use email and password <span aria-hidden="true">→</span>
      </button>
      <p className="staff-auth-security">
        <span aria-hidden="true">●</span> Badge access is revocable and PIN protected
      </p>
    </form>
  );
}

function ThemePreview({
  theme,
  onChange,
}: {
  theme: AuthTheme;
  onChange: (theme: AuthTheme) => void;
}) {
  if (new URLSearchParams(window.location.search).get('previewThemes') !== '1') {
    return null;
  }
  return (
    <nav className="auth-theme-preview" aria-label="Preview staff authentication themes">
      {authThemes.map((item, index) => (
        <button
          key={item}
          type="button"
          aria-label={`Preview theme ${String.fromCharCode(65 + index)}: ${item}`}
          aria-pressed={item === theme}
          onClick={() => onChange(item)}
        >
          {String.fromCharCode(65 + index)}
        </button>
      ))}
    </nav>
  );
}
