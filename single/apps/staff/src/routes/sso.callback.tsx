import { activateTerminal } from '../desktop/policy.js';
import { returnToNative } from '../lib/native-transfer.js';
import { badgeSection, consumeBadgeLink } from '../lib/badge-link.js';
import { consumeReportLink } from '@hotelqr/report-ui/report-link';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useAuthPresentation } from '../lib/auth-presentation.js';
import { AuthDesignFrame } from '../components/auth-design-frame.js';
import {
  AuthenticatorForm,
  type AuthenticatorEnrollment,
} from '../components/authenticator-form.js';
import { RecoveryCodesPanel } from '../components/recovery-codes-panel.js';
import { loginStart } from '../lib/mobile.js';
import { currentUser, saveSession, type StaffIdentity } from '../lib/auth.js';
export const Route = createFileRoute('/sso/callback')({
  validateSearch: (search: Record<string, unknown>) => ({
    code: typeof search.code === 'string' ? search.code : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  component: SsoCallbackPage,
});
function SsoCallbackPage() {
  const presentation = useAuthPresentation(),
    navigate = useNavigate(),
    search = Route.useSearch(),
    code = useRef(search.code),
    started = useRef(false);
  const finishNavigation = async () => {
    if (!(await activateTerminal())) {
      setError(
        'Could not verify this till. Check your connection and ask the owner to check POS terminals in QR Admin. Use Practice for local testing.',
      );
      return;
    }
    if (await returnToNative()) return;
    const report = consumeReportLink('staff');
    const badge = consumeBadgeLink();
    if (badge) await navigate({ to: '/security', hash: badgeSection, replace: true });
    else if (report) window.location.assign(report);
    else await navigate({ to: await loginStart(currentUser()), replace: true });
  };
  const [enrollment, setEnrollment] = useState<AuthenticatorEnrollment | null>(null),
    [account, setAccount] = useState('Company account'),
    [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState(
      search.error
        ? 'Company sign-in could not be completed. Start again or contact your hotel administrator.'
        : '',
    ),
    [mfa, setMfa] = useState(false),
    [busy, setBusy] = useState(false);
  async function finish(mfaCode?: string) {
    if (!code.current) {
      setError('The SSO response is incomplete. Start again from sign in.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/auth/sso/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.current, mfaCode }),
      });
      const body = (await response.json()) as {
        accessToken?: string;
        user?: StaffIdentity;
        enrollment?: AuthenticatorEnrollment;
        account?: string;
        recoveryCodes?: string[];
        error?: { code?: string; message?: string };
      };
      if (body.enrollment) {
        setEnrollment(body.enrollment);
        setAccount(body.account ?? 'Company account');
        setMfa(true);
        return;
      }
      if (body.error?.code === 'MFA_REQUIRED') {
        setMfa(true);
        if (mfaCode) setError(body.error.message ?? 'The code could not be verified');
        return;
      }
      if (!response.ok || !body.accessToken || !body.user)
        throw new Error(body.error?.message ?? 'Company sign-in failed. Start again from sign in.');
      saveSession({ accessToken: body.accessToken, user: body.user });
      code.current = undefined;
      if (body.recoveryCodes?.length) {
        setRecoveryCodes(body.recoveryCodes);
        return;
      }
      await finishNavigation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Company sign-in failed');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    window.history.replaceState({}, '', window.location.pathname);
    if (!search.error) void finish();
  }, []);
  if (recoveryCodes)
    return (
      <RecoveryCodesPanel
        hotelName={presentation.hotelName}
        codes={recoveryCodes}
        onContinue={() => void finishNavigation()}
        theme={presentation.theme}
      />
    );
  return (
    <AuthDesignFrame
      theme={presentation.theme}
      hotelName={presentation.hotelName}
      title={
        enrollment
          ? 'Set up your authenticator'
          : mfa
            ? 'Verify your identity'
            : 'Completing sign-in'
      }
      description={
        mfa
          ? 'Your company account is verified. Enter your HotelQR authenticator or recovery code to open your workspace.'
          : ''
      }
      kicker="Company identity"
      stage={enrollment ? 'enroll' : mfa ? 'verify' : 'callback'}
    >
      <div aria-live="polite">
        {error && !mfa && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {mfa ? (
          <AuthenticatorForm
            account={account}
            enrollment={enrollment}
            busy={busy}
            error={error}
            embedded
            onBack={() => window.location.assign('/login')}
            onSubmit={(event) => {
              event.preventDefault();
              void finish(String(new FormData(event.currentTarget).get('mfaCode') ?? '').trim());
            }}
          />
        ) : (
          !error && <p role="status">Verifying your company identity…</p>
        )}
        <a href="/login">Return to sign in</a>
      </div>
    </AuthDesignFrame>
  );
}
