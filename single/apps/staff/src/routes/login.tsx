import '../desktop/display-mode.css';
import { IndependentPOS, OfflineUnlock, type LocalShift } from '../desktop/independent.js';
import { usePosConnection, ConnectionNotice } from '../desktop/connection.js';
import type { SsoStatus } from '@hotelqr/contracts';
import { ProfilePicker } from '../desktop/profiles.js';
import { PosGuide } from '../desktop/guide.js';
import { activateTerminal } from '../desktop/policy.js';
import { returnToNative } from '../lib/native-transfer.js';
import { badgeSection, consumeBadgeLink } from '../lib/badge-link.js';
import { consumeReportLink } from '@hotelqr/report-ui/report-link';
import { SignInSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { RecoveryCodesPanel } from '../components/recovery-codes-panel.js';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  SsoStatusSchema,
  StaffLoginSchema,
  StaffSuperAdminSetupStatusSchema,
  StaffAuthThemeSchema,
  type StaffAuthTheme,
} from '@hotelqr/contracts';
import { loginStart } from '../lib/mobile.js';
import { currentUser, saveSession } from '../lib/auth.js';
import type { StaffIdentity } from '../lib/auth.js';
import { useStaffI18n } from '../lib/i18n.js';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { AuthenticatorForm } from '../components/authenticator-form.js';
import {
  AuthDesignFrame,
  type AuthMethod,
  type AuthStep,
} from '../components/auth-design-frame.js';
import { isAuthDesign } from '../lib/auth-presentation.js';
import { ArrowRight, Fingerprint, Mail, ScanLine } from 'lucide-react';

export const Route = createFileRoute('/login')({ component: LoginPage });

const authThemes = StaffAuthThemeSchema.options;
type AuthTheme = StaffAuthTheme;

function isAuthTheme(value: unknown): value is AuthTheme {
  return typeof value === 'string' && authThemes.includes(value as AuthTheme);
}

function previewTheme(): AuthTheme | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('theme');
  return isAuthTheme(value) ? value : null;
}

function LoginPage() {
  const connection = usePosConnection();
  const [local, begin] = useState<LocalShift>();
  if (local) return <IndependentPOS session={local} />;
  if (connection && !connection.settings)
    return (
      <ConnectionNotice connection={connection}>
        <OfflineUnlock begin={begin} />
      </ConnectionNotice>
    );
  return <LoginForm settings={connection?.settings} />;
}

function LoginForm({ settings }: { settings?: SsoStatus }) {
  const { t } = useStaffI18n();
  const navigate = useNavigate();
  type PrintTarget = { propertyId: string; staffId: string };
  const finishNavigation = async (printTarget?: PrintTarget) => {
    if (!(await activateTerminal())) {
      setError(
        'Could not verify this till. Check your connection and ask the owner to check POS terminals in QR Admin. Use Practice for local testing.',
      );
      return;
    }
    if (printTarget) {
      await navigate({
        to: '/transactions',
        search: { propertyId: printTarget.propertyId, staff: printTarget.staffId },
        replace: true,
      });
      return;
    }
    if (await returnToNative()) return;
    const report = consumeReportLink('staff');
    const badge = consumeBadgeLink();
    if (badge) await navigate({ to: '/security', hash: badgeSection, replace: true });
    else if (report) window.location.assign(report);
    else await navigate({ to: await loginStart(currentUser()), replace: true });
  };
  const queryTheme = previewTheme();
  const [configuredTheme, setTheme] = useState<AuthTheme>(queryTheme ?? settings?.theme ?? 'aura');
  const theme = configuredTheme;
  // Load enabled methods before mounting inputs, including theme previews.
  const [presentationReady, setPresentationReady] = useState(Boolean(settings));
  const [hotelName, setHotelName] = useState(settings?.hotelName ?? 'HotelQR');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [ssoEnabled, setSsoEnabled] = useState(settings?.enabled ?? false);
  const [ssoLabel, setSsoLabel] = useState(settings?.label ?? '');
  const [passkeyEnabled, setPasskeyEnabled] = useState(settings?.passkeyEnabled ?? false);
  const [badgeEnabled, setBadgeEnabled] = useState(settings?.badgeEnabled ?? false);
  const [method, setMethod] = useState<AuthMethod>('password');
  const [step, setStep] = useState<AuthStep>('password');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [passkeyStep, setPasskeyStep] = useState<{
    authenticatorChallenge: string;
    account: string;
  } | null>(null);
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [enrollment, setEnrollment] = useState<{ secret: string; provisioningUri: string } | null>(
    null,
  );
  function restartSignIn() {
    setPasskeyStep(null);
    setCredentials(null);
    setMfaRequired(false);
    setEnrollment(null);
    setNotice('');
    setError('');
  }

  useEffect(() => {
    void fetch('/api/v1/auth/setup/status', { cache: 'no-store' })
      .then((response) => response.json())
      .then((value) => {
        const parsed = StaffSuperAdminSetupStatusSchema.safeParse(value);
        if (parsed.success && parsed.data.setupAvailable) void navigate({ to: '/setup' });
      })
      .catch(() => undefined);
    if (window.hotelPOS) return;
    void fetch('/api/v1/auth/sso/status', { cache: 'no-store' })
      .then((response) => response.json())
      .then((value) => {
        const parsed = SsoStatusSchema.safeParse(value);
        if (!parsed.success) return;
        setSsoEnabled(parsed.data.enabled);
        setSsoLabel(parsed.data.label ?? '');
        setPasskeyEnabled(parsed.data.passkeyEnabled);
        setBadgeEnabled(parsed.data.badgeEnabled);
        setHotelName(parsed.data.hotelName);
        if (!queryTheme) setTheme(parsed.data.theme);
      })
      .catch(() => setSsoEnabled(false))
      .finally(() => setPresentationReady(true));
  }, [navigate, queryTheme]);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const form = new FormData(event.currentTarget);
    try {
      const email =
        credentials?.email ??
        String(form.get('email') ?? '')
          .trim()
          .toLowerCase();
      const password = credentials?.password ?? String(form.get('password') ?? '');
      const mfaCode = String(form.get('mfaCode') ?? '')
        .trim()
        .toUpperCase();
      if (passkeyStep) {
        const result = await fetch('/api/v1/auth/passkeys/authentication/verify?portal=staff', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            authenticatorChallenge: passkeyStep.authenticatorChallenge,
            mfaCode,
          }),
        });
        await saveLoginResponse(result);
        setPasskeyStep(null);
        setEnrollment(null);
        return;
      }
      const endpoint = enrollment ? '/api/v1/auth/mfa/confirm' : '/api/v1/auth/login';
      let response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          enrollment
            ? { email, password, code: mfaCode }
            : { email, password, ...(mfaCode ? { mfaCode } : {}) },
        ),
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
        setCredentials({ email, password });
        setMfaRequired(true);
        setNotice(t('login.mfaEnroll'));
        return;
      }
      if (body.error?.code === 'MFA_REQUIRED') {
        setCredentials({ email, password });
        setMfaRequired(true);
        if (mfaRequired)
          setError(
            body.error.message ??
              'Code not accepted. Check the account in your authenticator app, or use an unused recovery code.',
          );
        return;
      }
      if (!response.ok || !body.accessToken || !body.user) {
        if (body.error?.code === 'INVALID_CREDENTIALS' && mfaRequired) {
          restartSignIn();
          throw new Error(
            'Sign-in could not continue. Start again with your credentials; after repeated failed attempts, wait 15 minutes before retrying.',
          );
        }
        throw new Error(body.error?.message ?? t('login.failed'));
      }
      saveSession({
        accessToken: body.accessToken,
        user: body.user,
      });
      setCredentials(null);
      setEnrollment(null);
      if (body.recoveryCodes?.length) {
        setRecoveryCodes(body.recoveryCodes);
        return;
      }
      await finishNavigation();
    } catch (reason) {
      setError(
        reason instanceof SyntaxError
          ? 'The sign-in service returned an incomplete response. Check your connection and try again.'
          : reason instanceof Error
            ? reason.message
            : t('login.failed'),
      );
    } finally {
      setBusy(false);
    }
  };

  const saveLoginResponse = async (response: Response) => {
    const body = (await response.json()) as {
      printTarget?: PrintTarget;
      accessToken?: string;
      user?: StaffIdentity;
      error?: { code?: string; message?: string };
      recoveryCodes?: string[];
    };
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
    await finishNavigation(body.printTarget);
  };

  const [waitingForBrowser, waitForBrowser] = useState(false);
  useEffect(
    () => () => {
      void window.hotelPOS?.cancelSignIn();
    },
    [],
  );
  const browserLogin = async () => {
    const terminal = window.hotelPOS;
    if (!terminal || busy) return;
    setError('');
    setBusy(true);
    waitForBrowser(true);
    try {
      const transfer = await terminal.browserSignIn();
      waitForBrowser(false);
      if (!transfer) {
        setError('Browser sign-in ended. Try again or sign in here with your staff account.');
        return;
      }
      const result = await fetch('/api/v1/auth/native/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(transfer),
        signal: AbortSignal.timeout(15000),
      });
      await saveLoginResponse(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Browser sign-in failed.');
    } finally {
      waitForBrowser(false);
      setBusy(false);
    }
  };

  const [priorKey, showPrior] = useState(false);
  const signInWithPasskey = async (legacy = false) => {
    const portal = legacy ? '' : '?portal=staff';
    if (window.hotelPOS) return browserLogin();
    setBusy(true);
    setError('');
    try {
      if (!browserSupportsWebAuthn()) throw new Error('This browser does not support passkeys.');
      const optionsResponse = await fetch('/api/v1/auth/passkeys/authentication/options' + portal, {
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
      const verification = await fetch('/api/v1/auth/passkeys/authentication/verify' + portal, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: ceremony.challengeId, response }),
      });
      if (verification.ok) {
        const next = (await verification.clone().json()) as {
          authenticatorChallenge?: string;
          account?: string;
          enrollment?: { secret: string; provisioningUri: string };
        };
        if (next.authenticatorChallenge) {
          setPasskeyStep({
            authenticatorChallenge: next.authenticatorChallenge,
            account: next.account ?? '',
          });
          setEnrollment(next.enrollment ?? null);
          setMfaRequired(true);
          return;
        }
      }
      await saveLoginResponse(verification);
    } catch (reason) {
      showPrior(true);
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
        enrollment?: { secret: string; provisioningUri: string };
      } | null;
      if (body?.enrollment) {
        setEnrollment(body.enrollment);
        return 'mfa-required' as const;
      }
      if (body?.error?.code === 'MFA_REQUIRED') {
        if (mfaCode)
          setError(
            'Code not accepted. Check the account in your authenticator app, or use an unused recovery code.',
          );
        return 'mfa-required' as const;
      }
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
      ssoEnabled={ssoEnabled || !!window.hotelPOS}
      ssoLabel={
        window.hotelPOS
          ? ssoEnabled
            ? 'Browser sign-in · ' + (ssoLabel || 'SSO')
            : 'Sign in via browser'
          : ssoLabel
      }
      onBrowser={window.hotelPOS ? browserLogin : undefined}
      passkeyEnabled={passkeyEnabled}
      badgeEnabled={badgeEnabled}
      mfaRequired={mfaRequired}
      enrollment={enrollment}
      account={passkeyStep?.account ?? credentials?.email ?? ''}
      onBack={restartSignIn}
      onSubmit={signIn}
      onPasskey={() => signInWithPasskey()}
      onBadge={signInWithBadge}
      method={method}
      onMethod={setMethod}
      onStepChange={setStep}
    />
  );

  if (!presentationReady) return <SignInSkeleton label="Loading secure sign-in options…" />;

  if (recoveryCodes) {
    return (
      <RecoveryCodesPanel
        hotelName={hotelName}
        codes={recoveryCodes}
        theme={theme}
        onContinue={() => void finishNavigation()}
      />
    );
  }

  const verifying = step === 'verify' || mfaRequired;
  const enrolling = verifying && Boolean(enrollment);
  const title = enrolling
    ? 'Set up your authenticator'
    : verifying
      ? 'Verify your identity'
      : step === 'choice'
        ? 'Choose how to sign in'
        : step === 'badge'
          ? 'Start your shift'
          : step === 'email'
            ? 'Enter your email or phone number'
            : theme === 'quiet_focus' || theme === 'prompt'
              ? 'Enter your password'
              : 'Welcome back';
  const description = enrolling
    ? 'Add this account to your authenticator app, then verify its code.'
    : verifying
      ? 'Use the current authenticator code for your work account.'
      : step === 'choice'
        ? 'Choose the method that works best for you and this device.'
        : step === 'badge'
          ? 'Scan your badge or enter its code, then enter your PIN.'
          : step === 'email'
            ? 'We’ll guide you through the next step.'
            : 'Sign in with the staff account assigned to you.';
  const signInStep = enrolling
    ? 'Security · Authenticator enrollment'
    : verifying
      ? theme === 'quiet_focus' || theme === 'prompt'
        ? 'Step 3 of 3 · Verify'
        : 'Step 2 of 2 · Verify'
      : step === 'choice'
        ? 'Staff portal · Access options'
        : step === 'email'
          ? 'Step 1 of 3 · Email or phone'
          : theme === 'quiet_focus' || theme === 'prompt'
            ? 'Step 2 of 3 · Password'
            : 'Step 1 of 2 · Sign in';
  return (
    <AuthDesignFrame
      theme={theme}
      hotelName={hotelName}
      title={title}
      description={description}
      kicker={
        window.hotelPOS ? `LadyLynx POS v${window.hotelPOS.version} · ${signInStep}` : signInStep
      }
      stage={enrolling ? 'enroll' : verifying ? 'verify' : 'signin'}
      method={method}
      step={step}
      badgeEnabled={badgeEnabled}
      passkeyEnabled={passkeyEnabled}
      onMethod={
        theme === 'shift_desk' || theme === 'sage_courtyard'
          ? (next) => {
              restartSignIn();
              setMethod(next);
            }
          : setMethod
      }
      onPasskey={() => void signInWithPasskey()}
      busy={busy}
      preview={Boolean(queryTheme)}
    >
      {priorKey && !busy && (
        <button
          type="button"
          className="staff-auth-passkey"
          onClick={() => void signInWithPasskey(true)}
        >
          Use an older Staff-only passkey
        </button>
      )}
      {window.hotelPOS && <PosGuide />}
      {window.hotelPOS &&
        !window.hotelPOS.practice &&
        !verifying &&
        !waitingForBrowser &&
        !queryTheme && <ProfilePicker disabled={busy} finish={saveLoginResponse} />}
      {waitingForBrowser ? (
        <div role="status" className="staff-browser-login">
          <h2>Finish sign-in in your browser</h2>
          <p>
            Sign in to the staff portal, confirm your account and open LadyLynx POS when prompted.
            This request expires in five minutes.
          </p>
          <button
            type="button"
            className="ops-button"
            onClick={() => void window.hotelPOS?.cancelSignIn()}
          >
            Cancel browser sign-in
          </button>
        </div>
      ) : (
        form
      )}
      <ThemePreview theme={theme} onChange={setTheme} />
    </AuthDesignFrame>
  );
}

interface CredentialFormProps {
  theme: AuthTheme;
  busy: boolean;
  error: string;
  notice: string;
  onBrowser?: () => Promise<void>;
  ssoEnabled: boolean;
  ssoLabel: string;
  passkeyEnabled: boolean;
  badgeEnabled: boolean;
  mfaRequired: boolean;
  enrollment: { secret: string; provisioningUri: string } | null;
  account: string;
  onBack: () => void;
  method: AuthMethod;
  onMethod: (method: AuthMethod) => void;
  onStepChange: (step: AuthStep) => void;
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
  onBrowser,
  ssoEnabled,
  ssoLabel,
  passkeyEnabled,
  badgeEnabled,
  mfaRequired,
  enrollment,
  account,
  onBack,
  onSubmit,
  onPasskey,
  onBadge,
  method,
  onMethod,
  onStepChange,
}: CredentialFormProps) {
  const { t } = useStaffI18n();
  const modern = isAuthDesign(theme);
  const progressive = theme === 'prompt' || theme === 'quiet_focus';
  const [identified, setIdentified] = useState(!progressive);
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const choiceStart = useRef<HTMLButtonElement>(null);
  const returnToEmail = () => {
    setIdentified(false);
    setShowPassword(false);
    onBack();
    requestAnimationFrame(() => emailInput.current?.focus());
  };

  useEffect(() => {
    setIdentified(!progressive);
    setEmail('');
    onMethod(
      theme === 'access_hub' && (badgeEnabled || passkeyEnabled)
        ? 'choice'
        : (theme === 'scan' || theme === 'shift_desk') && badgeEnabled
          ? 'badge'
          : 'password',
    );
  }, [badgeEnabled, passkeyEnabled, progressive, theme, onMethod]);
  useEffect(() => {
    onStepChange(
      mfaRequired
        ? 'verify'
        : method === 'choice'
          ? 'choice'
          : method === 'badge'
            ? 'badge'
            : progressive && !identified
              ? 'email'
              : 'password',
    );
  }, [mfaRequired, method, progressive, identified, onStepChange]);

  useEffect(() => {
    if (
      theme === 'shift_desk' ||
      theme === 'sage_courtyard' ||
      theme === 'ivory_identity' ||
      theme === 'access_hub'
    )
      setShowPassword(false);
  }, [method, theme]);

  useEffect(() => {
    if (theme !== 'access_hub' || mfaRequired) return;
    requestAnimationFrame(() => {
      if (method === 'password') emailInput.current?.focus();
      else if (method === 'choice') choiceStart.current?.focus();
    });
  }, [method, theme, mfaRequired]);

  if (mfaRequired) {
    return (
      <AuthenticatorForm
        account={account}
        enrollment={enrollment}
        busy={busy}
        error={error}
        onSubmit={onSubmit}
        onBack={() => {
          if (theme === 'quiet_focus' || theme === 'prompt') {
            setIdentified(false);
            setEmail('');
            requestAnimationFrame(() => emailInput.current?.focus());
          }
          setShowPassword(false);
          onBack();
        }}
        embedded={modern}
      />
    );
  }

  if (method === 'badge') {
    return (
      <BadgeLoginForm
        enrollment={enrollment}
        busy={busy}
        error={error}
        onSubmit={onBadge}
        usePassword={() => {
          if (theme === 'access_hub') {
            onBack();
            onMethod('choice');
            return;
          }
          if (theme === 'prompt' || theme === 'quiet_focus') returnToEmail();
          else if (theme === 'ivory_identity') onBack();
          onMethod('password');
        }}
        onRestart={onBack}
        embedded={modern}
        terminalMode={theme === 'scan'}
        deskMode={theme === 'shift_desk'}
        hubMode={theme === 'access_hub'}
        onStepChange={onStepChange}
      />
    );
  }

  if (method === 'choice')
    return (
      <div
        className="auth-method-choice"
        role="group"
        aria-label="Choose a sign-in method"
        aria-busy={busy}
      >
        <button
          type="button"
          className="auth-choice"
          ref={choiceStart}
          disabled={busy}
          onClick={() => {
            onBack();
            onMethod('password');
          }}
        >
          <Mail aria-hidden="true" />
          <span>
            Email or phone<small>Use your account password</small>
          </span>
          <ArrowRight className="hub-choice-arrow" aria-hidden="true" />
        </button>
        {passkeyEnabled && (
          <button type="button" className="auth-choice" disabled={busy} onClick={onPasskey}>
            <Fingerprint aria-hidden="true" />
            <span>
              Passkey
              <small>{busy ? 'Opening device sign-in…' : 'Face, fingerprint or device PIN'}</small>
            </span>
            <ArrowRight className="hub-choice-arrow" aria-hidden="true" />
          </button>
        )}
        {badgeEnabled && (
          <button
            type="button"
            className="auth-choice"
            disabled={busy}
            onClick={() => {
              onBack();
              onMethod('badge');
            }}
          >
            <ScanLine aria-hidden="true" />
            <span>
              Staff badge<small>For shared hotel terminals</small>
            </span>
            <ArrowRight className="hub-choice-arrow" aria-hidden="true" />
          </button>
        )}
        {error && (
          <p className="staff-auth-error" role="alert">
            {error}
          </p>
        )}
        {ssoEnabled && (
          <a
            className="staff-auth-sso"
            onClick={
              onBrowser
                ? (e) => {
                    e.preventDefault();
                    void onBrowser();
                  }
                : undefined
            }
            href="/api/v1/auth/sso/start"
          >
            {ssoLabel || t('login.sso')}
          </a>
        )}
      </div>
    );

  return (
    <form
      className="staff-login-form"
      onSubmit={(event) => {
        if (progressive && !identified) {
          event.preventDefault();
          const input = emailInput.current;
          if (!input) return;
          const valid = StaffLoginSchema.shape.email.safeParse(input.value).success;
          input.setCustomValidity(valid ? '' : t('login.invalidIdentifier'));
          if (input.reportValidity()) setIdentified(true);
        } else onSubmit(event);
      }}
      aria-label="Staff sign in"
    >
      {passkeyEnabled &&
      !(theme === 'quiet_focus' && !identified) &&
      theme !== 'sage_courtyard' &&
      theme !== 'access_hub' &&
      theme !== 'scan' &&
      theme !== 'prompt' ? (
        <button className="staff-auth-passkey" type="button" disabled={busy} onClick={onPasskey}>
          <span className="staff-auth-passkey__glyph" aria-hidden="true">
            {modern ? <Fingerprint aria-hidden="true" /> : '◎'}
          </span>
          <span>
            Continue with passkey<small>Face, fingerprint, or device PIN</small>
          </span>
          <span aria-hidden="true">↗</span>
        </button>
      ) : null}
      {passkeyEnabled &&
      !(theme === 'quiet_focus' && !identified) &&
      theme !== 'sage_courtyard' &&
      theme !== 'access_hub' &&
      theme !== 'scan' &&
      theme !== 'prompt' ? (
        <span className="staff-auth-divider">or use your staff account</span>
      ) : null}
      {progressive && identified ? (
        <>
          <p className="auth-account-summary">{email}</p>
          <button
            type="button"
            className="auth-change-email"
            disabled={busy}
            onClick={returnToEmail}
          >
            Change sign-in details
          </button>
          <input type="hidden" name="email" value={email} />
        </>
      ) : (
        <label className="staff-auth-field staff-auth-field--email">
          <span>{t('login.email')}</span>
          <input
            ref={emailInput}
            name="email"
            type="text"
            autoCapitalize="none"
            spellCheck={false}
            autoComplete="username"
            placeholder={t('login.email')}
            required
            value={email}
            onChange={(event) => {
              event.currentTarget.setCustomValidity('');
              setEmail(event.currentTarget.value);
            }}
          />
        </label>
      )}

      {progressive && !identified ? (
        <button className="staff-auth-next" type="submit">
          Continue <span aria-hidden="true">→</span>
        </button>
      ) : (
        <div className="staff-auth-credentials">
          <label className="staff-auth-field">
            <span>{t('login.password')}</span>
            <span className={modern ? 'auth-password-field' : undefined}>
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder={modern ? 'Enter your password' : undefined}
                required
                autoFocus={progressive && identified}
              />
              {modern && (
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              )}
            </span>
          </label>

          <button className="staff-auth-submit" type="submit" disabled={busy}>
            <span>{busy ? t('login.signingIn') : t('login.signIn')}</span>
            <span aria-hidden="true">↗</span>
          </button>
        </div>
      )}

      {notice && !enrollment ? <p className="staff-auth-notice">{notice}</p> : null}
      {error ? (
        <p className="staff-auth-error" role="alert">
          {error}
        </p>
      ) : null}

      {ssoEnabled &&
      theme !== 'prompt' &&
      (theme !== 'access_hub' || (!badgeEnabled && !passkeyEnabled)) ? (
        <a
          className="staff-auth-sso"
          onClick={
            onBrowser
              ? (e) => {
                  e.preventDefault();
                  void onBrowser();
                }
              : undefined
          }
          href="/api/v1/auth/sso/start"
        >
          {ssoLabel || t('login.sso')} <span aria-hidden="true">→</span>
        </a>
      ) : null}

      {passkeyEnabled && theme === 'quiet_focus' && !identified && (
        <button className="staff-auth-method" type="button" disabled={busy} onClick={onPasskey}>
          <Fingerprint aria-hidden="true" />
          Use a passkey
        </button>
      )}
      {badgeEnabled &&
      modern &&
      theme !== 'sage_courtyard' &&
      theme !== 'access_hub' &&
      theme !== 'scan' &&
      theme !== 'prompt' ? (
        <button
          className="staff-auth-method"
          type="button"
          disabled={busy}
          onClick={() => {
            if (theme === 'quiet_focus') returnToEmail();
            else if (theme === 'ivory_identity') onBack();
            onMethod('badge');
          }}
        >
          Use staff badge and PIN <span aria-hidden="true">→</span>
        </button>
      ) : null}

      {theme === 'prompt' && !identified && (passkeyEnabled || badgeEnabled || ssoEnabled) && (
        <div className="prompt-alternatives">
          <span className="staff-auth-divider">or choose another way</span>
          {passkeyEnabled && (
            <button
              className="staff-auth-passkey"
              type="button"
              disabled={busy}
              onClick={onPasskey}
            >
              <span className="staff-auth-passkey__glyph" aria-hidden="true">
                <Fingerprint />
              </span>
              <span>Continue with passkey</span>
              <span aria-hidden="true">↗</span>
            </button>
          )}
          {badgeEnabled && (
            <button
              className="staff-auth-method"
              type="button"
              disabled={busy}
              onClick={() => {
                onBack();
                onMethod('badge');
              }}
            >
              <ScanLine aria-hidden="true" />
              Use staff badge and PIN
            </button>
          )}
          {ssoEnabled && (
            <a
              className="staff-auth-sso"
              onClick={
                onBrowser
                  ? (e) => {
                      e.preventDefault();
                      void onBrowser();
                    }
                  : undefined
              }
              href="/api/v1/auth/sso/start"
            >
              {ssoLabel || t('login.sso')} <span aria-hidden="true">→</span>
            </a>
          )}
        </div>
      )}

      {theme === 'access_hub' && (passkeyEnabled || badgeEnabled) && (
        <button
          className="staff-auth-method"
          type="button"
          disabled={busy}
          onClick={() => {
            onBack();
            onMethod('choice');
          }}
        >
          Choose another sign-in method
        </button>
      )}

      <p className="staff-auth-security">
        <span aria-hidden="true">●</span> Encrypted session · Role-based access
      </p>
    </form>
  );
}

function BadgeLoginForm({
  busy,
  enrollment,
  error,
  onSubmit,
  usePassword,
  onRestart,
  embedded = false,
  terminalMode = false,
  deskMode = false,
  hubMode = false,
  onStepChange,
}: {
  busy: boolean;
  enrollment?: { secret: string; provisioningUri: string } | null;
  error: string;
  onSubmit: CredentialFormProps['onBadge'];
  usePassword: () => void;
  onRestart: () => void;
  embedded?: boolean;
  terminalMode?: boolean;
  deskMode?: boolean;
  hubMode?: boolean;
  onStepChange?: (step: AuthStep) => void;
}) {
  const [credential, setCredential] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [badgeCredentials, setBadgeCredentials] = useState<{
    credential: string;
    pin: string;
  } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState('');
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  useEffect(() => {
    onStepChange?.(badgeCredentials ? 'verify' : 'badge');
  }, [badgeCredentials, onStepChange]);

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
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanNotice(
        'Camera access is unavailable on this device. Use a USB scanner or enter the badge code.',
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
        const detector = new Detector({ formats: ['qr_code', 'code_128'] });
        timer = window.setInterval(() => {
          void detector
            .detect(video)
            .then((codes) => {
              const value = codes.find(
                (code) =>
                  code.rawValue?.startsWith('hqr_badge_v1_') ||
                  /^[0-9]{24}$/.test(code.rawValue ?? ''),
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

  if (badgeCredentials) {
    return (
      <AuthenticatorForm
        account="Staff badge"
        enrollment={enrollment}
        busy={busy}
        error={error}
        embedded={embedded}
        onBack={() => {
          setBadgeCredentials(null);
          setCredential('');
          setShowPin(false);
          onRestart();
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          const code = String(new FormData(event.currentTarget).get('mfaCode') ?? '')
            .trim()
            .toUpperCase();
          await onSubmit(badgeCredentials.credential, badgeCredentials.pin, code);
        }}
      />
    );
  }

  return (
    <form
      className="staff-login-form staff-badge-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = new FormData(event.currentTarget);
        const pin = String(form.get('pin') ?? '');
        const result = await onSubmit(credential, pin);
        if (result === 'mfa-required') {
          setScanning(false);
          setBadgeCredentials({ credential, pin });
        }
      }}
    >
      <div className={`staff-badge-capture${scanning ? ' is-scanning' : ''}`}>
        {embedded && <ScanLine aria-hidden="true" />}
        <video ref={setVideo} muted playsInline aria-label="Staff badge camera preview" />
        {terminalMode && (
          <p className="scan-capture-copy">Use your camera to scan your staff badge.</p>
        )}
        <button type="button" disabled={busy} onClick={() => setScanning((value) => !value)}>
          {scanning ? 'Stop camera' : credential ? 'Scan again' : 'Scan staff badge'}
        </button>
      </div>
      <label className="staff-auth-field">
        <span>Badge code</span>
        <input
          value={credential}
          onChange={(event) => setCredential(event.currentTarget.value.trim())}
          type="password"
          disabled={busy}
          autoFocus
          onKeyDown={(event) => {
            if (event.key === 'Enter' && credential) {
              event.preventDefault();
              event.currentTarget.form?.querySelector<HTMLInputElement>('input[name=pin]')?.focus();
            }
          }}
          aria-describedby={
            deskMode ? 'shift-badge-help' : terminalMode ? 'scan-badge-help' : undefined
          }
          autoComplete="off"
          placeholder="Scan badge QR or barcode"
          required
        />
      </label>
      {terminalMode && (
        <p className="scan-badge-help" id="scan-badge-help">
          Using a USB scanner? Select this field before scanning.
        </p>
      )}
      {deskMode && (
        <p className="shift-badge-help" id="shift-badge-help">
          USB scanner: select Badge code, then scan. You can also type the code.
        </p>
      )}
      <label className="staff-auth-field">
        <span>Six-digit staff PIN</span>
        <span className="auth-password-field">
          <input
            id="staff-badge-login-pin"
            name="pin"
            type={showPin ? 'text' : 'password'}
            disabled={busy}
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="000000"
            required
          />
          <button
            type="button"
            disabled={busy}
            aria-label={showPin ? 'Hide staff PIN' : 'Show staff PIN'}
            aria-controls="staff-badge-login-pin"
            aria-pressed={showPin}
            onClick={() => setShowPin((value) => !value)}
          >
            {showPin ? 'Hide' : 'Show'}
          </button>
        </span>
      </label>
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
      {!terminalMode && (
        <button className="staff-auth-method" type="button" disabled={busy} onClick={usePassword}>
          {hubMode ? 'Choose another sign-in method' : 'Use email or phone and password'}{' '}
          <span aria-hidden="true">→</span>
        </button>
      )}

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
