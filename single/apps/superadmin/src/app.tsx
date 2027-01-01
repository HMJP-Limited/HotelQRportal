import { GuestPolicies } from './administration/guest-policies.js';
import { guestPages, type GuestPage } from '@hotelqr/contracts';
import { ReceptionPolicy } from './administration/reception-policy.js';
import { ReceptionCalendar } from './administration/reception-calendar.js';
import { ReceptionTiming } from './administration/reception-timing.js';
import { ReceptionLayout } from './administration/reception-layout.js';
import { GuideLibrary } from '@hotelqr/report-ui/guides';
import { People } from '@hotelqr/report-ui/people';
import { io } from 'socket.io-client';
import { GreetingsPage } from './administration/greetings.js';
import { DirectorAccess } from './administration/director-access.js';
import { StaffDirectory } from '@hotelqr/report-ui/staff-team';
import { Distribution } from './administration/distribution.js';
import { PaystackOperationsPage } from './administration/paystack-operations.js';
import { Collections } from './administration/collections.js';
import { AiProviders } from './administration/ai-providers.js';
import { AiRouting } from './administration/ai-routing.js';
import { AiActivity } from './administration/ai-activity.js';
import { StaffSupportSettings } from './administration/staff-support.js';
import { PromotionCampaigns } from './administration/promotion-campaigns.js';
import { ShiftManagement } from './administration/shift-management.js';
import { passkeyLogin } from './administration/passkeys.js';
import { PosOperations, StaffSignin } from './administration/pos-operations.js';
import { TransactionSettings } from './administration/transaction-settings.js';
import { BreakfastSettings } from './administration/breakfast-settings.js';
import { ResourceAlert } from './administration/resources.js';
import { Software } from './administration/software.js';
import { PosDays } from './administration/pos-days.js';
import { MobileSessions } from './administration/mobile-sessions.js';
import { GuestInformationPage } from './guest-information.js';
import { LoadingSkeleton, SignInSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { SessionClock } from '@hotelqr/auth-ui/session-clock';
import {
  NotificationTemplatesPage,
  NotificationRulesPage,
  NotificationHistoryPage,
} from './administration/notification-centre.js';
import { consumeReportLink, rememberReportLink } from '@hotelqr/report-ui/report-link';
import { NotificationChannelsPage } from './administration/notification-layout.js';
import { SmsSettingsPage } from './administration/notification-sms.js';
import { WebhookSettingsPage } from './administration/notification-webhooks.js';
import { EmailSettingsPage } from './administration/notification-email.js';
import { ReportsPage } from './administration/reports.js';
import { HotelConfigurationPage } from './administration/configuration.js';
import { readOwnerPropertyHint, rememberOwnerProperty } from './administration/property-scope.js';
import { OwnerOrders } from '@hotelqr/report-ui';
import { SystemFinancePage } from './administration/system-finance.js';
import { LiveOperationsPage } from './administration/live-operations.js';
import type { OverviewPeriod, SystemOverview } from '@hotelqr/contracts';
import { SystemOverviewPanel } from './administration/system-overview.js';
import { HotelLogo, useHotelBrand } from '@hotelqr/auth-ui/brand';
import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SalesArchive } from '@hotelqr/report-ui/sales-archive';
import { OutletStock, ProjectVault } from '@hotelqr/report-ui/operations';
import { BookingPricing } from './administration/booking-pricing.js';
import { BookingInventory } from './administration/booking-inventory.js';
import { ownerApi } from './api.js';
import { loadOwnerSetupStatus } from './owner-setup-status.js';
import QRCode from 'qrcode';
import { buildOwnerLoginPayload } from './owner-auth-payload.js';
import { BrandSettingsPage } from './administration/brand-settings.js';
import { PortalAppearancePage } from './portal-appearance.js';
import { QrCardDesignsPage } from './qr-card-designs.js';
import { PrintManagement } from './print-management.js';
import { ReceiptPrintingPage } from './receipt-printing.js';
import {
  isHotelSuperAdmin,
  ownerIdentity,
  revokeOwnerSession,
  clearOwnerSession,
  ownerAccessToken,
  saveOwnerSession,
  type HotelSuperAdminIdentity,
} from './auth.js';

import { OwnerSidebar } from './administration/sidebar.js';
import { OwnerHeader } from './administration/header.js';
import { adminPages, type OwnerSection as Section } from './administration/navigation-data.js';
import { OwnerAccountSecurity } from './administration/account-security.js';
import { OutletServiceCharges } from './administration/outlet-service-charges.js';
import { AdminSettingsWorkspace } from './administration/workspace.js';
import { StaffMcpPlan, StaffTimeouts } from './administration/staff-operations-plan.js';
import { AccessGroupsPage } from './administration/access-groups.js';
import { StaffDirectoryOptionsPage } from './administration/staff-directory-options.js';
import { TeamPage } from './administration/team.js';
import { AuditPage } from './administration/audit.js';
import { PrivacyPage } from './administration/privacy.js';
import { StaffCardsPage } from './administration/staff-cards.js';
import { CorporateSsoPage } from './administration/corporate-sso.js';

const GuestOrderingSettings = lazy(() =>
  import('./guest-ordering-settings.js').then((module) => ({
    default: module.GuestOrderingSettings,
  })),
);

interface Outlet {
  id: string;
  nameI18n: Record<string, string>;
  type: string;
  isAcceptingOrders: boolean;
  pausedReason: string | null;
  leadTimeMinutes: number;
  _count: { tables: number; outletMenuItems: number };
}

interface Property {
  id: string;
  name: string;
  baseCurrency: string;
  timeZone: string;
  locale: string;
  status: string;
  _count: { rooms: number; menuItems: number; users: number };
  outlets: Outlet[];
}

interface OrderSummary {
  id: string;
  number: string;
  status: string;
  totalMinor: number;
  currency: string;
  paymentMethod: string;
  placedAt: string;
  outlet: { id: string; nameI18n: Record<string, string> };
  room: { number: string } | null;
  table: { label: string } | null;
}

interface AuditEntry {
  id: string;
  action: string;
  actorType: string;
  targetType: string | null;
  targetId: string | null;
  reason: string | null;
  propertyId: string | null;
  createdAt: string;
}

interface OwnerOverview {
  system?: SystemOverview;
  generatedAt: string;
  scope: { mode: 'single_hotel'; properties: number };
  navigation: { staffPortalOrigin: string };
  metrics: {
    activeOrders: number;
    atRiskOrders: number;
    completedOrders24h: number;
    revenue24h: Array<{ currency: string; amountMinor: number }>;
    openServiceRequests: number;
    activeStaff: number;
    pendingManagerActions: number;
    openBusinessDays: number;
    failedPrintJobs: number;
    blockedInvoices: number;
  };
  properties: Property[];
  recentOrders: OrderSummary[];
  recentAudit: AuditEntry[];
}

export function App() {
  const [identity, setIdentity] = useState<HotelSuperAdminIdentity | null>(() => ownerIdentity());
  if (!identity) return <OwnerAccess onAuthenticated={setIdentity} />;
  return (
    <HotelCommandCenter key={identity.id} identity={identity} onSignOut={() => setIdentity(null)} />
  );
}

function OwnerAccess({
  onAuthenticated,
}: {
  onAuthenticated: (identity: HotelSuperAdminIdentity) => void;
}) {
  useEffect(() => {
    rememberReportLink('owner');
  }, []);
  const [createdEmail, setCreatedEmail] = useState('');
  const setup = useQuery({
    queryKey: ['hotel-owner-setup'],
    queryFn: ({ signal }) => loadOwnerSetupStatus(signal),
    retry: false,
    networkMode: 'always',
    staleTime: 0,
  });

  if (setup.isLoading) return <SignInSkeleton label="Opening the hotel control centre…" />;
  if (setup.isError || !setup.data) {
    return (
      <AuthState
        title="The control centre is unavailable"
        detail="The ownership state could not be verified. Check the hotel API and try again."
        retry={() => void setup.refetch()}
      />
    );
  }
  if (setup.data.setupAvailable && !setup.data.setupConfigured) {
    return (
      <AuthState
        title="Owner setup needs configuration"
        detail="Configure a unique SUPERADMIN_SETUP_TOKEN with at least 32 random characters, restart the API, then reload this page."
        retry={() => void setup.refetch()}
      />
    );
  }
  if (setup.data.setupAvailable) {
    return (
      <FirstOwnerSetup
        hotelName={setup.data.hotelName}
        onCreated={(email) => {
          setCreatedEmail(email);
          window.history.replaceState({}, '', '/login');
          void setup.refetch();
        }}
      />
    );
  }
  return (
    <OwnerLogin
      hotelName={setup.data.hotelName}
      initialEmail={createdEmail}
      onAuthenticated={onAuthenticated}
    />
  );
}

function AuthShell({
  hotelName,
  kicker,
  title,
  description,
  children,
}: {
  hotelName: string;
  kicker: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="owner-auth">
      <section className="owner-auth__story">
        <Brand hotelName={hotelName} logoOnly />
        <div>
          <span className="owner-presence">Private hotel command network</span>
          <h2>Every service. One accountable view.</h2>
          <p>
            See live guest activity, staff, finance, outlets and system health without crossing into
            another hotel.
          </p>
        </div>
        <div className="owner-auth__assurance">
          <span>Single hotel</span>
          <span>MFA enforced</span>
          <span>Every action audited</span>
        </div>
      </section>
      <section className="owner-auth__workspace">
        <div className="owner-auth__panel">
          <span className="owner-kicker">{kicker}</span>
          <h1>{title}</h1>
          <p>{description}</p>
          {children}
        </div>
      </section>
    </main>
  );
}

function AuthState({
  title,
  detail,
  retry,
}: {
  title: string;
  detail?: string;
  retry?: () => void;
}) {
  return (
    <AuthShell
      hotelName="HotelQR"
      kicker="Owner access"
      title={title}
      description={detail ?? 'Verifying the protected hotel identity boundary.'}
    >
      <div className="owner-auth-state" aria-live="polite">
        <span aria-hidden="true" />
        <p>{retry ? 'The hotel gateway did not respond.' : 'Checking this deployment…'}</p>
        {retry ? <button onClick={retry}>Try again</button> : null}
      </div>
    </AuthShell>
  );
}

function FirstOwnerSetup({
  hotelName,
  onCreated,
}: {
  hotelName: string;
  onCreated: (email: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (password !== String(form.get('confirmPassword') ?? '')) {
      setMessage('Passwords do not match.');
      setBusy(false);
      return;
    }
    const email = String(form.get('email') ?? '')
      .trim()
      .toLowerCase();
    try {
      const response = await fetch('/api/v1/auth/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          setupToken: String(form.get('setupToken') ?? ''),
          email,
          name: String(form.get('name') ?? ''),
          password,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        created?: boolean;
        error?: { message?: string; details?: Array<{ message?: string }> };
        message?: string;
      };
      if (!response.ok || !body.created) {
        throw new Error(
          body.error?.details?.[0]?.message ??
            body.error?.message ??
            body.message ??
            'Owner setup failed',
        );
      }
      onCreated(email);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Owner setup failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      hotelName={hotelName}
      kicker="Initial Super Admin setup"
      title="Create the Hotel Super Admin"
      description="This first account owns the complete hotel system and creates every subsequent staff access. Setup closes permanently after creation."
    >
      <form className="owner-form" onSubmit={submit} aria-label="Create Hotel Super Admin">
        <label>
          Deployment setup code
          <input name="setupToken" type="password" minLength={32} maxLength={512} required />
        </label>
        <div className="owner-form__row">
          <label>
            Full name
            <input name="name" autoComplete="name" minLength={2} maxLength={160} required />
          </label>
          <label>
            Owner email
            <input name="email" type="email" autoComplete="username" required />
          </label>
        </div>
        <div className="owner-form__row">
          <PasswordField name="password" label="Create password" autoComplete="new-password" />
          <PasswordField
            name="confirmPassword"
            label="Confirm password"
            autoComplete="new-password"
          />
        </div>
        <small>Use 10+ characters with uppercase, lowercase, number and symbol.</small>
        {message ? (
          <p className="owner-message" role="alert">
            {message}
          </p>
        ) : null}
        <button type="submit" disabled={busy}>
          {busy ? 'Creating owner identity…' : 'Create Super Admin'}
        </button>
      </form>
    </AuthShell>
  );
}

function OwnerLogin({
  hotelName,
  initialEmail,
  onAuthenticated,
}: {
  hotelName: string;
  initialEmail: string;
  onAuthenticated: (identity: HotelSuperAdminIdentity) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [passkeyChallenge, setPasskeyChallenge] = useState<string | null>(null);
  const [needsMfa, setNeedsMfa] = useState(false);
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [qrCode, setQrCode] = useState('');
  const [qrError, setQrError] = useState(false);
  const [enrollment, setEnrollment] = useState<{ secret: string; provisioningUri: string } | null>(
    null,
  );
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  useEffect(() => {
    setQrCode('');
    setQrError(false);
    if (!enrollment) return;
    let active = true;
    void QRCode.toDataURL(enrollment.provisioningUri, {
      width: 256,
      margin: 4,
      errorCorrectionLevel: 'M',
    }).then(
      (url) => {
        if (active) setQrCode(url);
      },
      () => {
        if (active) setQrError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [enrollment]);

  function restartSignIn() {
    setPasskeyChallenge(null);
    setCredentials(null);
    setNeedsMfa(false);
    setEnrollment(null);
    setQrCode('');
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    const form = new FormData(event.currentTarget);
    const email =
      credentials?.email ??
      String(form.get('email') ?? '')
        .trim()
        .toLowerCase();
    const password = credentials?.password ?? String(form.get('password') ?? '');
    const mfaCode = String(form.get('mfaCode') ?? '');
    try {
      const endpoint = passkeyChallenge
        ? '/api/v1/auth/passkeys/authentication/verify?portal=admin'
        : enrollment
          ? '/api/v1/auth/mfa/confirm'
          : '/api/v1/auth/login';
      let response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(
          passkeyChallenge
            ? { authenticatorChallenge: passkeyChallenge, mfaCode: mfaCode.trim().toUpperCase() }
            : enrollment
              ? { email: email.trim().toLowerCase(), password, code: mfaCode.trim() }
              : buildOwnerLoginPayload(email, password, mfaCode),
        ),
      });
      const body = (await response.json()) as {
        accessToken?: string;
        user?: HotelSuperAdminIdentity;
        recoveryCodes?: string[];
        error?: { code?: string; message?: string };
      };
      if (passkeyChallenge && !response.ok) {
        if (body.error?.code !== 'INVALID_MFA') restartSignIn();
        throw new Error(body.error?.message ?? 'Passkey verification failed. Start sign-in again.');
      }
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
          throw new Error(setup.error?.message ?? 'Authenticator enrollment could not start');
        }
        setCredentials({ email, password });
        setEnrollment({ secret: setup.secret, provisioningUri: setup.provisioningUri });
        setNeedsMfa(true);
        setMessage('');
        return;
      }
      if (body.error?.code === 'MFA_REQUIRED') {
        setCredentials({ email, password });
        setNeedsMfa(true);
        setMessage(needsMfa ? (body.error.message ?? 'Check your code and try again.') : '');
        return;
      }
      if (!response.ok || !body.accessToken || !body.user) {
        if (body.error?.code === 'INVALID_CREDENTIALS' && needsMfa) {
          restartSignIn();
          throw new Error(
            'Sign-in could not continue. Start again with your credentials; after repeated failed attempts, wait 15 minutes before retrying.',
          );
        }
        throw new Error(body.error?.message ?? 'Sign-in failed');
      }
      if (!isHotelSuperAdmin(body.user)) {
        await fetch('/api/v1/auth/logout', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
          credentials: 'same-origin',
        });
        throw new Error('This portal requires the Hotel Super Admin account.');
      }
      setCredentials(null);
      setEnrollment(null);
      setQrCode('');
      saveOwnerSession({ accessToken: body.accessToken, user: body.user });
      if (body.recoveryCodes?.length) {
        setRecoveryCodes(body.recoveryCodes);
        return;
      }
      window.history.replaceState({}, '', consumeReportLink('owner') ?? '/');
      onAuthenticated(body.user);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCodes) {
    return (
      <AuthShell
        hotelName={hotelName}
        kicker="Super Admin security · Step 3 of 3"
        title="Save your recovery codes"
        description="Each code works once if your authenticator is unavailable. They will not be shown again."
      >
        <div className="owner-recovery" aria-label="One-time recovery codes">
          {recoveryCodes.map((code) => (
            <code key={code}>{code}</code>
          ))}
        </div>
        <button
          className="owner-primary"
          onClick={() => {
            const identity = ownerIdentity();
            if (identity) {
              window.history.replaceState({}, '', consumeReportLink('owner') ?? '/');
              onAuthenticated(identity);
            }
          }}
        >
          I have stored these safely
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      hotelName={hotelName}
      kicker={
        enrollment
          ? 'Super Admin security · Step 2 of 3'
          : needsMfa
            ? 'Super Admin security · Step 2 of 2'
            : 'Super Admin sign in · Step 1'
      }
      title={
        enrollment
          ? 'Set up your authenticator'
          : needsMfa
            ? 'Verify your identity'
            : 'Open the command centre'
      }
      description={
        enrollment
          ? 'Scan this QR code with your authenticator app, then enter the six-digit code it generates.'
          : needsMfa
            ? 'Enter the code from your authenticator app, or use a one-time recovery code.'
            : 'Use the protected owner identity created for this hotel. Staff accounts cannot enter this portal.'
      }
    >
      <form
        className="owner-form"
        onSubmit={submit}
        aria-label={needsMfa ? 'Owner authenticator verification' : 'Hotel Super Admin sign in'}
      >
        {!needsMfa ? (
          <>
            <label>
              Owner email
              <input
                name="email"
                type="email"
                autoComplete="username"
                defaultValue={initialEmail}
                required
              />
            </label>
            <PasswordField name="password" label="Password" autoComplete="current-password" />
          </>
        ) : null}
        {enrollment ? (
          <div className="owner-enrollment">
            {qrCode ? (
              <img
                className="owner-enrollment__qr"
                src={qrCode}
                width={256}
                height={256}
                alt="Scan to add your HotelQR account to your authenticator"
              />
            ) : (
              <p role="status">
                {qrError
                  ? 'QR code unavailable. Use the setup key below.'
                  : 'Preparing your QR code…'}
              </p>
            )}
            <a href={enrollment.provisioningUri}>Open in authenticator on this device</a>
            <details open={qrError}>
              <summary>Can’t scan? Enter the setup key manually</summary>
              <code>{enrollment.secret}</code>
            </details>
          </div>
        ) : null}
        {needsMfa ? (
          <label>
            {enrollment ? 'Six-digit authenticator code' : 'Authenticator or recovery code'}
            <input
              key={enrollment ? 'enroll-code' : 'verify-code'}
              name="mfaCode"
              autoComplete="one-time-code"
              autoFocus
              inputMode={enrollment ? 'numeric' : 'text'}
              pattern={enrollment ? '[0-9]{6}' : undefined}
              minLength={6}
              maxLength={enrollment ? 6 : 14}
              required
            />
          </label>
        ) : null}
        {needsMfa ? (
          <p className="owner-mfa-help">
            Use the current code for this HotelQR account. Codes change every 30 seconds; check
            automatic date and time on your phone if a code is rejected. Repeated failures
            temporarily lock sign-in. An unused recovery code also works for an existing
            authenticator.
          </p>
        ) : null}
        {message ? (
          <p className="owner-message" role="alert">
            {message}
          </p>
        ) : null}
        <button type="submit" disabled={busy}>
          {busy
            ? 'Verifying…'
            : enrollment
              ? 'Confirm authenticator'
              : needsMfa
                ? 'Verify and sign in'
                : 'Continue securely'}
        </button>
        {!needsMfa && !enrollment && (
          <button
            type="button"
            className="owner-secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMessage('');
              try {
                const session = await passkeyLogin();
                if ('authenticatorChallenge' in session) {
                  if (!session.authenticatorChallenge)
                    throw new Error('Please start sign-in again.');
                  setPasskeyChallenge(session.authenticatorChallenge);
                  setEnrollment(session.enrollment ?? null);
                  setNeedsMfa(true);
                  return;
                }
                if (!session.accessToken || !isHotelSuperAdmin(session.user))
                  throw new Error('This portal requires a Hotel Super Admin account.');
                saveOwnerSession(session);
                window.history.replaceState({}, '', consumeReportLink('owner') ?? '/');
                onAuthenticated(session.user);
              } catch (e) {
                setMessage(e instanceof Error ? e.message : 'Unable to sign in with a passkey.');
              } finally {
                setBusy(false);
              }
            }}
          >
            Sign in with a passkey
          </button>
        )}
        {needsMfa ? (
          <button className="owner-secondary" type="button" disabled={busy} onClick={restartSignIn}>
            Back to sign in
          </button>
        ) : null}
      </form>
    </AuthShell>
  );
}

function PasswordField({
  name,
  label,
  autoComplete,
}: {
  name: string;
  label: string;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label>
      {label}
      <span className="owner-password">
        <input
          name={name}
          aria-label={label}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={autoComplete === 'new-password' ? 10 : 1}
          maxLength={256}
          pattern={
            autoComplete === 'new-password'
              ? '(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{10,}'
              : undefined
          }
          required
        />
        <button type="button" onClick={() => setVisible((value) => !value)}>
          {visible ? 'Hide' : 'Show'}
        </button>
      </span>
    </label>
  );
}

function HotelCommandCenter({
  identity,
  onSignOut,
}: {
  identity: HotelSuperAdminIdentity;
  onSignOut: () => void;
}) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<Section>(() => sectionFromPath());
  const [navOpen, setNavOpen] = useState(false);
  const preference = `hotelqr.owner.sidebar-collapsed.${identity.id}`;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(preference) === 'true';
    } catch {
      return false;
    }
  });
  function chooseSidebar(collapsed: boolean) {
    setSidebarCollapsed(collapsed);
    try {
      localStorage.setItem(preference, String(collapsed));
    } catch {
      // Navigation remains available when this browser cannot store preferences.
    }
  }
  const [reportPeriod, setReportPeriod] = useState<OverviewPeriod>('24h');
  const overview = useQuery({
    queryKey: ['owner-overview', reportPeriod],
    placeholderData: (previous) => previous,
    queryFn: () =>
      ownerApi<OwnerOverview>(
        `/api/v1/superadmin/overview${reportPeriod === '24h' ? '' : `?period=${reportPeriod}`}`,
      ),
    refetchInterval: 30_000,
  });
  const [requestedPropertyId, setPropertyId] = useState(
    () =>
      (['/access/staff-mcp', '/access/staff'].includes(window.location.pathname) &&
        new URLSearchParams(location.search).get('property')) ||
      readOwnerPropertyHint(identity.id, identity.roles[0]?.propertyId ?? ''),
  );
  const propertyId = overview.data
    ? (overview.data.properties.find((p) => p.id === requestedPropertyId)?.id ??
      overview.data.properties[0]?.id ??
      '')
    : requestedPropertyId;

  useEffect(() => {
    const handler = () => {
      setSection(sectionFromPath());
      setNavOpen(false);
    };
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);
  useEffect(() => {
    if (!overview.data?.properties.some((property) => property.id === propertyId)) return;
    if (requestedPropertyId !== propertyId) setPropertyId(propertyId);
    rememberOwnerProperty(identity.id, propertyId);
  }, [overview.data, propertyId, requestedPropertyId, identity.id]);

  const lowStock = useQuery({
    queryKey: ['stock-alerts', propertyId, identity.id],
    enabled: !!propertyId && !!overview.data,
    queryFn: () =>
      ownerApi<
        { id: string; product: string; location: string; available: number; minimum: number }[]
      >('/api/v1/staff/sku/' + propertyId + '/stock-alerts'),
    refetchInterval: 30000,
    retry: false,
  });
  const approvals = useQuery({
    queryKey: ['shift-approvals', propertyId, identity.id],
    enabled: !!propertyId && !!overview.data,
    queryFn: () =>
      ownerApi<{ pending: number }>('/api/v1/staff/oversight/' + propertyId + '/shift-approvals'),
    retry: false,
    refetchInterval: 30000,
  });
  useEffect(() => {
    if (!propertyId) return;
    const socket = io('/realtime', { auth: (cb) => cb({ token: ownerAccessToken() }) });
    const update = () => {
      void queryClient.invalidateQueries({ queryKey: ['shift-approvals', propertyId] });
      void queryClient.invalidateQueries({
        queryKey: ['/api/v1/admin/properties/' + propertyId + '/shift-duty'],
      });
    };
    socket.on('shift.changed', update);
    socket.on('connect', update);
    socket.on('auth.refresh', () => {
      socket.disconnect();
      socket.connect();
    });
    return () => {
      socket.disconnect();
    };
  }, [propertyId, queryClient]);
  function navigate(next: Section, forProperty?: string) {
    if (!window.dispatchEvent(new Event('hotelqr:before-admin-navigation', { cancelable: true })))
      return;
    if (forProperty) setPropertyId(forProperty);
    window.history.pushState({}, '', next === 'overview' ? '/' : `/${next}`);
    setSection(next);
    setNavOpen(false);
  }

  return (
    <div className="owner-shell" data-sidebar-collapsed={sidebarCollapsed}>
      <SessionClock request={ownerApi} token={ownerAccessToken} clear={clearOwnerSession} />
      <a className="owner-skip-link" href="#owner-main-content">
        Skip to main content
      </a>
      <OwnerSidebar
        section={section}
        hotelName={
          overview.data?.properties.find((property) => property.id === propertyId)?.name ??
          'HotelQR'
        }
        identity={identity}
        open={navOpen}
        collapsed={sidebarCollapsed}
        expand={() => chooseSidebar(false)}
        onOpen={() => setNavOpen(true)}
        close={() => setNavOpen(false)}
        navigate={navigate}
        staffOrigin={overview.data?.navigation.staffPortalOrigin}
        signOut={async () => {
          await revokeOwnerSession();
          window.history.replaceState({}, '', '/login');
          onSignOut();
        }}
      />
      <main className="owner-main" id="owner-main-content" tabIndex={-1}>
        <OwnerHeader
          section={section}
          title={titleFor(section)}
          identity={identity}
          properties={overview.data?.properties ?? []}
          propertyId={propertyId}
          onPropertyChange={(id) => {
            if (
              window.dispatchEvent(
                new Event('hotelqr:before-admin-navigation', { cancelable: true }),
              )
            )
              setPropertyId(id);
          }}
          navigate={navigate}
          navOpen={navOpen}
          sidebarCollapsed={sidebarCollapsed}
          toggleSidebar={() => chooseSidebar(!sidebarCollapsed)}
          openNavigation={() => setNavOpen(true)}
          staffOrigin={overview.data?.navigation.staffPortalOrigin}
          onRefresh={async () => {
            if (
              window.dispatchEvent(
                new Event('hotelqr:before-admin-navigation', { cancelable: true }),
              )
            )
              await queryClient.invalidateQueries(
                { refetchType: 'active' },
                { throwOnError: true },
              );
          }}
          updatedAt={overview.dataUpdatedAt}
          activity={overview.data?.recentAudit ?? []}
          signOut={async () => {
            await revokeOwnerSession();
            window.history.replaceState({}, '', '/login');
            onSignOut();
          }}
        />
        {!!lowStock.data?.length && (
          <details
            style={{
              maxHeight: '35vh',
              overflow: 'auto',
              padding: 10,
              background: '#fff4d6',
              color: '#532900',
            }}
          >
            <summary style={{ cursor: 'pointer' }}>
              <strong role="status">Low stock ({lowStock.data.length})</strong>
            </summary>
            {lowStock.data.map((row) => (
              <div key={row.id}>
                {row.location} · {row.product} — {row.available} left (minimum {row.minimum})
              </div>
            ))}
          </details>
        )}
        {!!approvals.data?.pending && (
          <div role="alert">
            <button className="apply" onClick={() => navigate('access/shifts')}>
              Shift extensions awaiting approval ({approvals.data.pending})
            </button>
          </div>
        )}
        {overview.data && propertyId && section !== 'infrastructure/resources' && (
          <ResourceAlert
            key={propertyId}
            propertyId={propertyId}
            open={() => navigate('infrastructure/resources')}
          />
        )}
        {overview.isLoading ? <LoadingSkeleton label="Loading the hotel command view…" /> : null}
        {overview.isError ? (
          <PageState tone="error">
            The hotel command view could not load. Any displayed snapshot may be out of date.{' '}
            <button type="button" onClick={() => void overview.refetch()}>
              Try again
            </button>
          </PageState>
        ) : null}
        {overview.data ? (
          <>
            {section === 'overview' ? (
              <SystemOverviewPanel
                data={overview.data}
                period={reportPeriod}
                onPeriodChange={setReportPeriod}
                navigate={navigate}
                refreshing={overview.isFetching}
              />
            ) : null}
            {section === 'operations' ? (
              <LiveOperationsPage
                key={propertyId}
                propertyId={propertyId}
                propertyName={
                  overview.data.properties.find((p) => p.id === propertyId)?.name ?? 'Hotel'
                }
                timeZone={
                  overview.data.properties.find((p) => p.id === propertyId)?.timeZone ?? 'UTC'
                }
                staffOrigin={overview.data.navigation.staffPortalOrigin}
              />
            ) : null}
            {section === 'team' ? (
              <TeamPage key={propertyId} initialPropertyId={propertyId} navigate={navigate} />
            ) : null}
            {section.startsWith('executive/') && propertyId && (
              <OwnerOrders
                key={identity.id + propertyId + section}
                admin
                registerPage
                page={section.slice('executive/'.length)}
                navigatePage={(page) => navigate(('executive/' + page) as Section, propertyId)}
                request={ownerApi}
                operator={identity.id}
                propertyId={propertyId}
              />
            )}
            {section === 'finance' ? (
              <>
                <OwnerOrders
                  key={identity.id + propertyId}
                  admin
                  request={ownerApi}
                  operator={identity.id}
                  propertyId={propertyId}
                />
                <SystemFinancePage
                  properties={overview.data.properties}
                  staffOrigin={overview.data.navigation.staffPortalOrigin}
                />
              </>
            ) : null}
            {section === 'configuration' ? (
              <HotelConfigurationPage
                key={propertyId}
                properties={overview.data.properties}
                propertyId={propertyId}
                integrations={overview.data.system?.integrations}
                generatedAt={overview.data.generatedAt}
                staffOrigin={overview.data.navigation.staffPortalOrigin}
                navigate={navigate}
                refresh={() => void overview.refetch()}
                refreshing={overview.isFetching}
                stale={overview.isError}
              />
            ) : null}
            {section === 'audit' || section === 'access/audit' ? (
              <AuditPage key={propertyId} initialPropertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'notifications/templates' ? (
              <NotificationTemplatesPage
                key={propertyId}
                propertyId={propertyId}
                navigate={navigate}
              />
            ) : null}
            {section === 'notifications/rules' ? (
              <NotificationRulesPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'notifications/history' ? (
              <NotificationHistoryPage
                key={propertyId}
                propertyId={propertyId}
                navigate={navigate}
              />
            ) : null}
            {section === 'notifications/channels' ? (
              <NotificationChannelsPage
                key={propertyId}
                propertyId={propertyId}
                navigate={navigate}
              />
            ) : null}
            {section === 'notifications/sms' ? (
              <SmsSettingsPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'notifications/webhooks' ? (
              <WebhookSettingsPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'notifications/greetings' && propertyId ? (
              <GreetingsPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'notifications/email' ? (
              <EmailSettingsPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section.startsWith('reports/') ? (
              <ReportsPage
                key={`${section}-${propertyId}`}
                page={section.split('/')[1]}
                propertyId={propertyId}
                navigate={navigate}
              />
            ) : null}
            {(section.startsWith('software/') || section.startsWith('infrastructure/')) &&
              propertyId && (
                <Software
                  key={propertyId + section}
                  propertyId={propertyId}
                  page={section}
                  navigate={navigate}
                />
              )}
            {section === 'access/terminals' && (
              <MobileSessions
                desktop
                key={'desktop' + propertyId}
                propertyId={propertyId}
                navigate={navigate}
              />
            )}
            {section === 'access/mobile' && (
              <MobileSessions key={propertyId} propertyId={propertyId} navigate={navigate} />
            )}
            {section === 'access/timeouts' && (
              <StaffTimeouts key={propertyId} propertyId={propertyId} navigate={navigate} />
            )}
            {section === 'access/staff-mcp' && (
              <StaffMcpPlan navigate={navigate} propertyId={propertyId} />
            )}
            {section === 'inventory/outlets' && propertyId && (
              <OutletStock
                key={propertyId + identity.id}
                user={identity.id}
                api={ownerApi}
                property={propertyId}
                settings
              />
            )}
            {section === 'credentials/vault' &&
              propertyId &&
              identity.roles.some(
                (r) => r.propertyId === propertyId && r.role === 'group_admin' && !r.outletId,
              ) && (
                <ProjectVault
                  key={propertyId + identity.id}
                  user={identity.id}
                  api={ownerApi}
                  property={propertyId}
                />
              )}
            {section === 'access/groups' ? (
              <AccessGroupsPage
                key={propertyId}
                property={
                  identity.roles.some(
                    (r) => r.propertyId === propertyId && r.role === 'group_admin' && !r.outletId,
                  )
                    ? propertyId
                    : undefined
                }
                navigate={navigate}
              />
            ) : null}
            {section === 'access/security' ? <OwnerAccountSecurity navigate={navigate} /> : null}
            {section.startsWith('printing/') && propertyId && (
              <PrintManagement
                key={section + propertyId}
                propertyId={propertyId}
                page={section}
                navigate={navigate}
              />
            )}
            {section === 'settings/receipts' ? (
              <ReceiptPrintingPage
                key={propertyId}
                propertyId={propertyId}
                propertyName={
                  overview.data.properties.find((property) => property.id === propertyId)?.name ??
                  'Selected hotel'
                }
              />
            ) : null}
            {section === 'settings/guest-information' && (
              <GuestInformationPage key={propertyId} propertyId={propertyId} />
            )}
            {section === 'settings/qr-designs' ? (
              <QrCardDesignsPage
                key={propertyId}
                propertyId={propertyId}
                propertyName={
                  overview.data.properties.find((property) => property.id === propertyId)?.name ??
                  'Selected hotel'
                }
                staffOrigin={overview.data.navigation.staffPortalOrigin}
                navigate={navigate}
              />
            ) : null}
            {section.startsWith('settings/booking-room-management/') &&
              propertyId &&
              (section.startsWith('settings/booking-room-management/') &&
              Object.hasOwn(guestPages, section.split('/')[2]) ? (
                <GuestPolicies
                  key={propertyId + section}
                  property={propertyId}
                  page={section.split('/')[2] as GuestPage}
                />
              ) : section.endsWith('/messages') || section.endsWith('/offline') ? (
                <ReceptionPolicy
                  key={propertyId + section}
                  property={propertyId}
                  page={section.endsWith('/messages') ? 'messages' : 'offline'}
                />
              ) : section.endsWith('/calendar') ? (
                <ReceptionCalendar key={propertyId} property={propertyId} />
              ) : section.endsWith('/alerts') ? (
                <ReceptionTiming key={propertyId} property={propertyId} />
              ) : section.endsWith('/workspace') ? (
                <ReceptionLayout key={propertyId} property={propertyId} />
              ) : section.endsWith('/rates') || section.endsWith('/discounts') ? (
                <BookingPricing
                  key={section + propertyId}
                  property={propertyId}
                  discounts={section.endsWith('/discounts')}
                />
              ) : (
                <BookingInventory
                  key={section + propertyId}
                  property={propertyId}
                  page={section.split('/').pop()!}
                />
              ))}
            {section === 'access/guides' && propertyId && (
              <GuideLibrary key={propertyId} property={propertyId} api={ownerApi} />
            )}
            {section === 'access/people' && propertyId && (
              <People
                key={propertyId}
                property={propertyId}
                staffOrigin={overview.data.navigation.staffPortalOrigin}
                api={ownerApi}
                admin
              />
            )}
            {section === 'access/shifts' && (
              <ShiftManagement propertyId={propertyId} key={propertyId} navigate={navigate} />
            )}
            {section === 'access/live-test' && propertyId && (
              <StaffDirectory
                key={propertyId}
                actor={identity.id}
                property={propertyId}
                admin
                request={ownerApi}
                directorSettings={(id) => (
                  <DirectorAccess key={id} property={propertyId} user={id} />
                )}
              />
            )}
            {section === 'access/staff' ? (
              <TeamPage key={propertyId} initialPropertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'access/departments' || section === 'access/job-titles' ? (
              <StaffDirectoryOptionsPage
                key={section + propertyId}
                kind={section === 'access/departments' ? 'departments' : 'jobTitles'}
                propertyId={propertyId}
                propertyName={
                  overview.data.properties.find((property) => property.id === propertyId)?.name
                }
                navigate={navigate}
              />
            ) : null}
            {section === 'access/cards' ? (
              <StaffCardsPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'access/sso' ? (
              <CorporateSsoPage key={propertyId} propertyId={propertyId} navigate={navigate} />
            ) : null}
            {section === 'access/privacy' ? (
              <PrivacyPage key={propertyId} initialPropertyId={propertyId} navigate={navigate} />
            ) : null}
            {section.startsWith('distribution/') && (
              <Distribution
                navigate={navigate}
                page={section.slice(13)}
                property={propertyId}
                key={propertyId}
              />
            )}
            {(section.startsWith('paystack/') ||
              section.startsWith('paystack-system/') ||
              section.startsWith('paystack-lab/')) && (
              <PaystackOperationsPage
                navigate={navigate}
                section={section}
                propertyId={propertyId}
                key={propertyId + section}
              />
            )}
            {section === 'payments/collections' && (
              <Collections navigate={navigate} propertyId={propertyId} key={propertyId} />
            )}
            {(section === 'settings/order-routing' || section === 'payments/moniepoint') && (
              <PosOperations
                navigate={navigate}
                key={section + propertyId}
                propertyId={propertyId}
                bank={section === 'payments/moniepoint'}
              />
            )}
            {section.startsWith('data/') && (
              <SalesArchive
                key={section + propertyId}
                property={propertyId}
                admin
                view={section.slice(5)}
                request={ownerApi}
              />
            )}
            {section === 'ai/providers' && <AiProviders key={propertyId} propertyId={propertyId} />}
            {section === 'ai/routing' && <AiRouting key={propertyId} propertyId={propertyId} />}
            {section === 'ai/activity' && <AiActivity key={propertyId} propertyId={propertyId} />}
            {section === 'ai/support' && (
              <StaffSupportSettings key={propertyId} propertyId={propertyId} />
            )}
            {section === 'settings/staff-signin' && (
              <StaffSignin key={propertyId} propertyId={propertyId} />
            )}
            {section === 'settings/promotions' && (
              <PromotionCampaigns key={propertyId} propertyId={propertyId} />
            )}
            {section === 'settings/transactions' && (
              <TransactionSettings key={propertyId} propertyId={propertyId} />
            )}
            {section === 'settings/breakfast' && (
              <BreakfastSettings key={propertyId} propertyId={propertyId} />
            )}
            {section === 'payments/business-days' && (
              <PosDays key={propertyId} propertyId={propertyId} navigate={navigate} />
            )}
            {section === 'payments/vat-service-charges' && (
              <OutletServiceCharges key={propertyId} propertyId={propertyId} navigate={navigate} />
            )}
            {section === 'settings/brand' ? (
              <BrandSettingsPage
                navigate={navigate}
                key={propertyId}
                propertyId={propertyId}
                staffOrigin={overview.data.navigation.staffPortalOrigin}
              />
            ) : null}
            {section === 'settings/guest-ordering' ? (
              <Suspense fallback={<LoadingSkeleton label="Loading customer ordering settings…" />}>
                <GuestOrderingSettings key={propertyId} propertyId={propertyId} />
              </Suspense>
            ) : null}
            {section === 'settings/appearance' ? (
              <PortalAppearancePage
                propertyId={propertyId}
                key={propertyId}
                staffOrigin={overview.data.navigation.staffPortalOrigin ?? ''}
              />
            ) : null}
            {(
              [
                'settings/hotel-information',
                'settings/general',
                'settings/currencies',
                'settings/allergens',
                'settings/retention',
                'settings/printers',
                'payments/providers',
                'payments/firs',
                'payments/room-charges',
              ] as Section[]
            ).includes(section) ? (
              <AdminSettingsWorkspace
                navigate={navigate}
                key={`${section}-${propertyId}`}
                propertyId={propertyId}
                page={
                  (
                    {
                      'settings/hotel-information': 'information',
                      'settings/general': 'general',
                      'settings/currencies': 'currencies',
                      'settings/allergens': 'allergens',
                      'settings/retention': 'retention',
                      'settings/printers': 'printers',
                      'payments/providers': 'providers',
                      'payments/firs': 'firs',
                      'payments/room-charges': 'pms',
                    } as const
                  )[section as 'settings/general']
                }
              />
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
}

function Brand({ hotelName, logoOnly = false }: { hotelName: string; logoOnly?: boolean }) {
  const name = useHotelBrand()?.hotelName ?? hotelName;
  return (
    <div className="owner-brand">
      <HotelLogo hotelName={name} surface="dark" />
      {!logoOnly && (
        <div>
          <strong>{name}</strong>
          <small>Super Admin</small>
        </div>
      )}
    </div>
  );
}

function PageState({ children, tone }: { children: ReactNode; tone?: 'error' }) {
  return <div className={`owner-page-state ${tone ? 'is-error' : ''}`}>{children}</div>;
}

function sectionFromPath(): Section {
  const path = window.location.pathname.replace(/^\/|\/$/g, '');
  if (path === 'software/backups' || path === 'software/resources') {
    const next =
      path === 'software/backups' ? 'infrastructure/backups' : 'infrastructure/resources';
    window.history.replaceState(
      window.history.state,
      '',
      '/' + next + window.location.search + window.location.hash,
    );
    return next;
  }
  if (path === 'settings/staff-support') {
    window.history.replaceState(
      window.history.state,
      '',
      '/ai/support' + window.location.search + window.location.hash,
    );
    return 'ai/support';
  }
  if (path === 'access/hotel-view') {
    window.history.replaceState(
      window.history.state,
      '',
      '/software/hotel-view' + window.location.search + window.location.hash,
    );
    return 'software/hotel-view';
  }
  if (path === 'reports/channels') {
    window.history.replaceState({}, '', '/notifications/email');
    return 'notifications/email';
  }
  if (path in adminPages) return path as keyof typeof adminPages;
  const value = path.split('/')[0];
  return ['operations', 'team', 'finance', 'configuration', 'audit'].includes(value ?? '')
    ? (value as Section)
    : 'overview';
}

function titleFor(section: Section) {
  if (section in adminPages) return adminPages[section as keyof typeof adminPages];
  return {
    overview: 'Command overview',
    operations: 'Live operations',
    team: 'Staff & access',
    finance: 'Finance',
    configuration: 'Hotel configuration',
    audit: 'Audit & security',
  }[section as 'overview' | 'operations' | 'team' | 'finance' | 'configuration' | 'audit'];
}
