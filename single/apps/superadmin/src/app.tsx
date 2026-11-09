import { HotelLogo, useHotelBrand } from '@hotelqr/auth-ui/brand';
import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ownerApi } from './api.js';
import QRCode from 'qrcode';
import { buildOwnerLoginPayload } from './owner-auth-payload.js';
import { StaffAuthThemeSettings } from '@hotelqr/auth-ui';
import { BrandSettingsPage } from './administration/brand-settings.js';
import { StaffAppearanceSettings } from './staff-appearance.js';
import { QrDesignSettings } from '@hotelqr/qr-ui';
import {
  isHotelSuperAdmin,
  ownerIdentity,
  revokeOwnerSession,
  saveOwnerSession,
  type HotelSuperAdminIdentity,
} from './auth.js';

import { OwnerNavigation } from './administration/navigation.js';
import { OwnerAccountSecurity } from './administration/account-security.js';
import { AdminSettingsWorkspace } from './administration/workspace.js';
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

const adminPages = {
  'settings/general': 'General Settings',
  'settings/brand': 'Logos & Brand Kit',
  'settings/currencies': 'Currency Settings',
  'settings/allergens': 'Allergen Policy',
  'settings/retention': 'Data Retention',
  'settings/printers': 'Kitchen Printing',
  'settings/appearance': 'Portal Appearance',
  'settings/guest-ordering': 'Guest Ordering',
  'settings/qr-designs': 'QR Card Designs',
  'payments/providers': 'Payment Providers',
  'payments/firs': 'FIRS eInvoicing',
  'payments/room-charges': 'Room Charges & PMS',
  'access/security': 'Account Security',
  'access/staff': 'Staff Management',
  'access/cards': 'Badge & PIN · ID Cards',
  'access/sso': 'Corporate SSO',
  'access/audit': 'Audit History',
  'access/privacy': 'Privacy & Data Requests',
} as const;
type Section =
  | keyof typeof adminPages
  | 'overview'
  | 'operations'
  | 'team'
  | 'finance'
  | 'configuration'
  | 'audit';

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

interface LiveBoard {
  propertyId: string;
  totalInFlight: number;
  activeOrders: Array<
    OrderSummary & {
      ageSeconds: number;
      sla: 'on_track' | 'at_risk' | 'breached';
      items: Array<{ id: string; quantity: number; menuItemSnapshot: Record<string, unknown> }>;
    }
  >;
}

interface FinanceReport {
  propertyId: string;
  currency: string;
  from: string;
  to: string;
  revenueMinor: number;
  costOfGoodsMinor: number;
  grossProfitMinor: number;
  operatingExpenseMinor: number;
  operatingContributionMinor: number;
  missingCostLines: number;
  expenseCount: number;
  byCategory: Array<{ categoryId: string; name: string; amountMinor: number; count: number }>;
  budgets: Array<{
    id: string;
    amountMinor: number;
    spentMinor: number;
    remainingMinor: number;
    utilization: number;
  }>;
}

export function App() {
  const [identity, setIdentity] = useState<HotelSuperAdminIdentity | null>(() => ownerIdentity());
  if (!identity) return <OwnerAccess onAuthenticated={setIdentity} />;
  return <HotelCommandCenter identity={identity} onSignOut={() => setIdentity(null)} />;
}

function OwnerAccess({
  onAuthenticated,
}: {
  onAuthenticated: (identity: HotelSuperAdminIdentity) => void;
}) {
  const [createdEmail, setCreatedEmail] = useState('');
  const setup = useQuery({
    queryKey: ['hotel-owner-setup'],
    queryFn: async () => {
      const response = await fetch('/api/v1/auth/setup/status', { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not verify hotel ownership state');
      return response.json() as Promise<{
        setupAvailable: boolean;
        setupConfigured: boolean;
        hotelName: string;
      }>;
    },
    staleTime: 0,
  });

  if (setup.isLoading) return <AuthState title="Opening the hotel control centre…" />;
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
      kicker="One-time hotel ownership"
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
          {busy ? 'Creating owner identity…' : 'Create Hotel Super Admin'}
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
      const endpoint = enrollment ? '/api/v1/auth/mfa/confirm' : '/api/v1/auth/login';
      let response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(
          enrollment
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
      window.history.replaceState({}, '', '/');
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
        kicker="Owner security · Step 3 of 3"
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
              window.history.replaceState({}, '', '/');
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
          ? 'Owner security · Step 2 of 3'
          : needsMfa
            ? 'Owner security · Step 2 of 2'
            : 'Hotel owner sign in · Step 1'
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
  const [section, setSection] = useState<Section>(() => sectionFromPath());
  const [navOpen, setNavOpen] = useState(false);
  const overview = useQuery({
    queryKey: ['owner-overview'],
    queryFn: () => ownerApi<OwnerOverview>('/api/v1/superadmin/overview'),
    refetchInterval: 10_000,
  });
  const [propertyId, setPropertyId] = useState(identity.roles[0]?.propertyId ?? '');

  useEffect(() => {
    const handler = () => setSection(sectionFromPath());
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);
  useEffect(() => {
    if (
      overview.data?.properties.length &&
      !overview.data.properties.some((p) => p.id === propertyId)
    ) {
      setPropertyId(overview.data.properties[0]!.id);
    }
  }, [overview.data, propertyId]);

  function navigate(next: Section) {
    if (!window.dispatchEvent(new Event('hotelqr:before-admin-navigation', { cancelable: true })))
      return;
    window.history.pushState({}, '', next === 'overview' ? '/' : `/${next}`);
    setSection(next);
    setNavOpen(false);
  }

  return (
    <div className="owner-shell">
      <OwnerNavigation open={navOpen} close={() => setNavOpen(false)}>
        <Brand hotelName={overview.data?.properties[0]?.name ?? 'HotelQR'} />
        <div className="owner-sidebar__scope">
          <span>Control scope</span>
          <strong>Single hotel</strong>
          <small>{overview.data?.scope.properties ?? '—'} properties · no tenant switching</small>
        </div>
        <nav id="owner-navigation" aria-label="Hotel Super Admin navigation">
          {(
            [
              ['overview', 'Command overview'],
              ['operations', 'Live operations'],
              ['finance', 'Finance'],
              ['configuration', 'Hotel configuration'],
            ] as Array<[Section, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              className={section === value ? 'is-active' : ''}
              onClick={() => navigate(value)}
            >
              <span aria-hidden="true">{navIcon(value)}</span>
              {label}
            </button>
          ))}
          {(['Settings', 'Payment Settings', 'Access & Audit'] as const).map((group, index) => (
            <details
              className="owner-nav-group"
              key={group}
              open={section.startsWith(['settings/', 'payments/', 'access/'][index])}
            >
              <summary>{group}</summary>
              {Object.entries(adminPages)
                .filter(([path]) => path.startsWith(['settings/', 'payments/', 'access/'][index]))
                .map(([path, label]) => (
                  <button
                    key={path}
                    className={section === path ? 'is-active' : ''}
                    onClick={() => navigate(path as Section)}
                  >
                    {label}
                  </button>
                ))}
            </details>
          ))}
        </nav>
        <div className="owner-sidebar__account">
          <span>Hotel Super Admin</span>
          <strong>{identity.name}</strong>
          <small>{identity.email}</small>
          <button
            onClick={async () => {
              await revokeOwnerSession();
              window.history.replaceState({}, '', '/login');
              onSignOut();
            }}
          >
            Sign out
          </button>
        </div>
      </OwnerNavigation>
      <main className="owner-main">
        <header className="owner-topbar">
          <div>
            <span className="owner-presence">Live hotel control</span>
            <strong>{titleFor(section)}</strong>
          </div>
          <div className="owner-topbar__actions">
            <button
              type="button"
              className="owner-menu-toggle"
              aria-haspopup="dialog"
              aria-expanded={navOpen}
              aria-controls="owner-navigation"
              onClick={() => setNavOpen(true)}
            >
              Menu
            </button>
            {overview.data?.navigation.staffPortalOrigin ? (
              <a href={overview.data.navigation.staffPortalOrigin}>Open Staff Portal</a>
            ) : null}
            {overview.data?.properties.length ? (
              <select
                aria-label="Selected property"
                value={propertyId}
                onChange={(event) => {
                  if (
                    window.dispatchEvent(
                      new Event('hotelqr:before-admin-navigation', { cancelable: true }),
                    )
                  )
                    setPropertyId(event.target.value);
                }}
              >
                {overview.data.properties.map((property) => (
                  <option key={property.id} value={property.id}>
                    {property.name}
                  </option>
                ))}
              </select>
            ) : null}
            <button onClick={() => void overview.refetch()}>Refresh</button>
          </div>
        </header>
        {overview.isLoading ? <PageState>Loading the hotel command view…</PageState> : null}
        {overview.isError ? (
          <PageState tone="error">The hotel command view could not load.</PageState>
        ) : null}
        {overview.data ? (
          <>
            {section === 'overview' ? <OverviewPanel data={overview.data} /> : null}
            {section === 'operations' ? (
              <OperationsPanel data={overview.data} propertyId={propertyId} />
            ) : null}
            {section === 'team' ? <TeamPage /> : null}
            {section === 'finance' ? <FinancePanel propertyId={propertyId} /> : null}
            {section === 'configuration' ? (
              <ConfigurationPanel data={overview.data} propertyId={propertyId} />
            ) : null}
            {section === 'audit' || section === 'access/audit' ? <AuditPage /> : null}
            {section === 'access/security' ? <OwnerAccountSecurity /> : null}
            {section === 'settings/qr-designs' ? (
              <div className="owner-page">
                <QrDesignSettings propertyId={propertyId} request={ownerApi} />
              </div>
            ) : null}
            {section === 'access/staff' ? <TeamPage /> : null}
            {section === 'access/cards' ? (
              <StaffCardsPage key={propertyId} propertyId={propertyId} />
            ) : null}
            {section === 'access/sso' ? (
              <CorporateSsoPage key={propertyId} propertyId={propertyId} />
            ) : null}
            {section === 'access/privacy' ? <PrivacyPage /> : null}
            {section === 'settings/brand' ? (
              <BrandSettingsPage
                key={propertyId}
                propertyId={propertyId}
                staffOrigin={overview.data.navigation.staffPortalOrigin}
              />
            ) : null}
            {section === 'settings/guest-ordering' ? (
              <div className="owner-page">
                <PageHeader
                  eyebrow="Settings"
                  title="Guest Ordering"
                  body="Choose the guest ordering design and presentation for your hotel and outlets."
                />
                <Suspense fallback={<p role="status">Loading customer ordering settings…</p>}>
                  <GuestOrderingSettings key={propertyId} propertyId={propertyId} />
                </Suspense>
              </div>
            ) : null}
            {section === 'settings/appearance' ? (
              <div className="owner-page">
                <PageHeader
                  eyebrow="Settings"
                  title="Portal Appearance"
                  body="Choose the staff dashboard and authentication designs."
                />
                <StaffAppearanceSettings />
                <StaffAuthThemeSettings
                  request={ownerApi}
                  staffOrigin={overview.data.navigation.staffPortalOrigin}
                  scopeKey="owner"
                />
              </div>
            ) : null}
            {(
              [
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
                key={`${section}-${propertyId}`}
                propertyId={propertyId}
                page={
                  (
                    {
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

function OverviewPanel({ data }: { data: OwnerOverview }) {
  const alerts =
    data.metrics.atRiskOrders + data.metrics.failedPrintJobs + data.metrics.blockedInvoices;
  return (
    <div className="owner-page">
      <PageHeader
        eyebrow="God view · single hotel"
        title="The whole operation, as it is now."
        body="One owner view across guest demand, service delivery, staff, money and system exceptions."
      />
      <section className="owner-metrics" aria-label="Hotel operating metrics">
        <Metric
          label="Orders in flight"
          value={data.metrics.activeOrders}
          detail={`${data.metrics.atRiskOrders} need attention`}
          tone={data.metrics.atRiskOrders ? 'warning' : 'good'}
        />
        <Metric
          label="Completed · 24h"
          value={data.metrics.completedOrders24h}
          detail={revenueText(data.metrics.revenue24h)}
        />
        <Metric
          label="Guest requests"
          value={data.metrics.openServiceRequests}
          detail="Open or claimed"
          tone={data.metrics.openServiceRequests ? 'warning' : 'good'}
        />
        <Metric
          label="Active staff"
          value={data.metrics.activeStaff}
          detail={`${data.metrics.pendingManagerActions} approvals waiting`}
        />
        <Metric
          label="Open cash days"
          value={data.metrics.openBusinessDays}
          detail="Across all outlets"
        />
        <Metric
          label="System alerts"
          value={alerts}
          detail={`${data.metrics.failedPrintJobs} print · ${data.metrics.blockedInvoices} invoice`}
          tone={alerts ? 'danger' : 'good'}
        />
      </section>
      <div className="owner-grid owner-grid--wide">
        <Panel title="Live and recent orders" meta="Newest first">
          <OrderTable orders={data.recentOrders.slice(0, 10)} />
        </Panel>
        <Panel title="Accountable activity" meta="Immutable audit trail">
          <ActivityList entries={data.recentAudit.slice(0, 10)} />
        </Panel>
      </div>
      <Panel title="Hotel operating map" meta="Every property and outlet">
        <PropertyMap properties={data.properties} />
      </Panel>
      <Panel title="Detailed control surfaces" meta="Same Hotel Super Admin identity">
        <div className="owner-control-links">
          {[
            ['Catalog & menus', '/catalog'],
            ['Restaurant setup', '/restaurant'],
            ['Kitchen display', '/kds'],
            ['Manager workspace', '/manager'],
            ['Identity security', '/security'],
            ['Privacy & consent', '/privacy'],
          ].map(([label, path]) => (
            <a key={path} href={`${data.navigation.staffPortalOrigin.replace(/\/$/, '')}${path}`}>
              <span>{label}</span>
              <strong aria-hidden="true">↗</strong>
            </a>
          ))}
        </div>
        <p className="owner-note">
          Detailed workforce screens live in the Staff Portal. The Hotel Super Admin retains full
          access there; no second owner or tenant identity is created.
        </p>
      </Panel>
    </div>
  );
}

function OperationsPanel({ data, propertyId }: { data: OwnerOverview; propertyId: string }) {
  const queryClient = useQueryClient();
  const live = useQuery({
    queryKey: ['owner-live', propertyId],
    queryFn: () => ownerApi<LiveBoard>(`/api/v1/manager/property/${propertyId}/live`),
    enabled: Boolean(propertyId),
    refetchInterval: 5_000,
  });
  const mutation = useMutation({
    mutationFn: ({
      path,
      method = 'POST',
      body,
    }: {
      path: string;
      method?: string;
      body?: unknown;
    }) => ownerApi(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['owner-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['owner-live', propertyId] }),
      ]);
    },
  });
  const property = data.properties.find((item) => item.id === propertyId);

  function toggleOutlet(outlet: Outlet) {
    if (outlet.isAcceptingOrders) {
      const reason = window.prompt(`Why should ordering pause at ${localName(outlet.nameI18n)}?`);
      if (reason?.trim())
        mutation.mutate({
          path: `/api/v1/staff/outlet/${outlet.id}/pause`,
          body: { reason: reason.trim() },
        });
    } else {
      mutation.mutate({ path: `/api/v1/staff/outlet/${outlet.id}/pause`, method: 'DELETE' });
    }
  }

  return (
    <div className="owner-page">
      <PageHeader
        eyebrow="Live operations"
        title="Intervene without losing context."
        body="Monitor service load, protect SLAs and control outlet availability from the owner view."
      />
      <Panel title="Outlet controls" meta={property?.name ?? ''}>
        <div className="owner-outlets">
          {property?.outlets.map((outlet) => (
            <article key={outlet.id}>
              <div>
                <span className={`owner-dot ${outlet.isAcceptingOrders ? 'good' : 'danger'}`} />
                <strong>{localName(outlet.nameI18n)}</strong>
              </div>
              <small>
                {outlet.type.replaceAll('_', ' ')} · {outlet.leadTimeMinutes} min target
              </small>
              {outlet.pausedReason ? <p>{outlet.pausedReason}</p> : null}
              <button
                className={outlet.isAcceptingOrders ? 'danger' : ''}
                onClick={() => toggleOutlet(outlet)}
                disabled={mutation.isPending}
              >
                {outlet.isAcceptingOrders ? 'Pause ordering' : 'Resume ordering'}
              </button>
            </article>
          ))}
        </div>
      </Panel>
      <Panel title="Orders in flight" meta={`${live.data?.totalInFlight ?? 0} active`}>
        {live.isLoading ? <PageState>Loading live orders…</PageState> : null}
        {live.data?.activeOrders.length ? (
          <div className="owner-live-orders">
            {live.data.activeOrders.map((order) => (
              <article key={order.id} className={`sla-${order.sla}`}>
                <div className="owner-live-orders__head">
                  <div>
                    <strong>#{order.number}</strong>
                    <span>{localName(order.outlet.nameI18n)}</span>
                  </div>
                  <Status value={order.status} />
                </div>
                <p>
                  {order.items
                    .map(
                      (item) => `${item.quantity}× ${String(item.menuItemSnapshot.name ?? 'Item')}`,
                    )
                    .join(' · ')}
                </p>
                <footer>
                  <span>{Math.floor(order.ageSeconds / 60)} min elapsed</span>
                  <strong>{order.sla.replace('_', ' ')}</strong>
                </footer>
              </article>
            ))}
          </div>
        ) : live.isSuccess ? (
          <Empty>No active orders for this property.</Empty>
        ) : null}
      </Panel>
    </div>
  );
}

function FinancePanel({ propertyId }: { propertyId: string }) {
  const from = dateDaysAgo(30);
  const to = dateDaysAgo(0);
  const report = useQuery({
    queryKey: ['owner-finance', propertyId, from, to],
    queryFn: () =>
      ownerApi<FinanceReport>(
        `/api/v1/admin/finance/report?propertyId=${propertyId}&from=${from}&to=${to}`,
      ),
    enabled: Boolean(propertyId),
  });
  if (report.isLoading) return <PageState>Building the financial view…</PageState>;
  if (report.isError || !report.data)
    return <PageState tone="error">The financial view could not load.</PageState>;
  const data = report.data;
  return (
    <div className="owner-page">
      <PageHeader
        eyebrow="Finance · last 30 days"
        title="Revenue and cost in one accountable view."
        body="Operational reporting from completed orders and approved expenses in the selected property."
      />
      <section className="owner-metrics">
        <Metric
          label="Revenue"
          value={money(data.revenueMinor, data.currency)}
          detail={`${data.from} — ${data.to}`}
        />
        <Metric
          label="Cost of goods"
          value={money(data.costOfGoodsMinor, data.currency)}
          detail={`${data.missingCostLines} lines missing cost`}
          tone={data.missingCostLines ? 'warning' : 'good'}
        />
        <Metric
          label="Gross profit"
          value={money(data.grossProfitMinor, data.currency)}
          detail="Before operating expenses"
        />
        <Metric
          label="Operating expenses"
          value={money(data.operatingExpenseMinor, data.currency)}
          detail={`${data.expenseCount} approved expenses`}
        />
        <Metric
          label="Contribution"
          value={money(data.operatingContributionMinor, data.currency)}
          detail="Revenue − COGS − expenses"
          tone={data.operatingContributionMinor < 0 ? 'danger' : 'good'}
        />
      </section>
      <div className="owner-grid owner-grid--wide">
        <Panel title="Expense categories" meta="Approved spend">
          {data.byCategory.length ? (
            <div className="owner-ranked">
              {data.byCategory.map((category) => (
                <div key={category.categoryId}>
                  <span>
                    {category.name}
                    <small>{category.count} entries</small>
                  </span>
                  <strong>{money(category.amountMinor, data.currency)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <Empty>No approved expenses in this period.</Empty>
          )}
        </Panel>
        <Panel title="Budget position" meta={`${data.budgets.length} budgets`}>
          {data.budgets.length ? (
            <div className="owner-ranked">
              {data.budgets.map((budget) => (
                <div key={budget.id}>
                  <span>
                    {Math.round(budget.utilization * 100)}% used
                    <small>{money(budget.remainingMinor, data.currency)} remaining</small>
                  </span>
                  <strong>{money(budget.spentMinor, data.currency)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <Empty>No overlapping budgets configured.</Empty>
          )}
        </Panel>
      </div>
    </div>
  );
}

function ConfigurationPanel({ data, propertyId }: { data: OwnerOverview; propertyId: string }) {
  const property = data.properties.find((p) => p.id === propertyId);
  return (
    <div className="owner-page admin-workspace">
      <PageHeader
        eyebrow="Hotel configuration"
        title="Hotel administration"
        body="Open a dedicated workspace for settings, payments or staff access."
      />
      <section className="staff-panel">
        <h2>{property?.name ?? 'Hotel settings'}</h2>
        <div className="admin-hub">
          {Object.entries(adminPages).map(([path, label]) => (
            <a key={path} href={`/${path}`}>
              {label}
              <span aria-hidden="true"> →</span>
            </a>
          ))}
        </div>
      </section>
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

function PageHeader({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <header className="owner-page-header">
      <span>{eyebrow}</span>
      <h1>{title}</h1>
      <p>{body}</p>
    </header>
  );
}

function Panel({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <section className="owner-panel">
      <header>
        <h2>{title}</h2>
        {meta ? <span>{meta}</span> : null}
      </header>
      {children}
    </section>
  );
}

function Metric({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string | number;
  detail: string;
  tone?: string;
}) {
  return (
    <article className={`owner-metric ${tone ? `is-${tone}` : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function OrderTable({ orders }: { orders: OrderSummary[] }) {
  if (!orders.length) return <Empty>No hotel orders yet.</Empty>;
  return (
    <div className="owner-table-wrap">
      <table className="owner-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Location</th>
            <th>Status</th>
            <th>Value</th>
            <th>Placed</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id}>
              <td>
                <strong>#{order.number}</strong>
                <small>{localName(order.outlet.nameI18n)}</small>
              </td>
              <td>
                {order.room
                  ? `Room ${order.room.number}`
                  : order.table
                    ? `Table ${order.table.label}`
                    : 'Outlet'}
              </td>
              <td>
                <Status value={order.status} />
              </td>
              <td>{money(order.totalMinor, order.currency)}</td>
              <td>{relativeTime(order.placedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActivityList({ entries }: { entries: AuditEntry[] }) {
  return (
    <div className="owner-activity">
      {entries.map((entry) => (
        <article key={entry.id}>
          <span className="owner-activity__mark" aria-hidden="true" />
          <div>
            <strong>{humanize(entry.action)}</strong>
            <small>
              {entry.actorType} · {relativeTime(entry.createdAt)}
            </small>
            {entry.reason ? <p>{entry.reason}</p> : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function PropertyMap({ properties }: { properties: Property[] }) {
  return (
    <div className="owner-property-map">
      {properties.map((property) => (
        <article key={property.id}>
          <header>
            <div>
              <strong>{property.name}</strong>
              <small>
                {property.timeZone} · {property.baseCurrency}
              </small>
            </div>
            <Status value={property.status} />
          </header>
          <div className="owner-property-stats">
            <span>{property._count.rooms} rooms</span>
            <span>{property._count.menuItems} menu items</span>
            <span>{property._count.users} staff records</span>
          </div>
          <div className="owner-property-outlets">
            {property.outlets.map((outlet) => (
              <span key={outlet.id}>
                <i className={`owner-dot ${outlet.isAcceptingOrders ? 'good' : 'danger'}`} />
                {localName(outlet.nameI18n)}
                <small>{outlet._count.tables} tables</small>
              </span>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

function Status({ value }: { value: string }) {
  return <span className={`owner-status status-${value}`}>{humanize(value)}</span>;
}

function PageState({ children, tone }: { children: ReactNode; tone?: 'error' }) {
  return <div className={`owner-page-state ${tone ? 'is-error' : ''}`}>{children}</div>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="owner-empty">{children}</p>;
}

function sectionFromPath(): Section {
  const path = window.location.pathname.replace(/^\/|\/$/g, '');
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

function navIcon(section: Section) {
  if (section in adminPages) return '◇';
  return {
    overview: '◫',
    operations: '◉',
    team: '◇',
    finance: '₦',
    configuration: '⌘',
    audit: '✓',
  }[section as 'overview' | 'operations' | 'team' | 'finance' | 'configuration' | 'audit'];
}

function localName(value: Record<string, string>) {
  return value.en ?? value['en-NG'] ?? Object.values(value)[0] ?? 'Outlet';
}

function humanize(value: string) {
  return value
    .replaceAll('.', ' · ')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function money(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function revenueText(values: Array<{ currency: string; amountMinor: number }>) {
  return values.length
    ? values.map((value) => money(value.amountMinor, value.currency)).join(' · ')
    : 'No completed revenue';
}

function relativeTime(value: string) {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (Math.abs(seconds) < 60) return formatter.format(seconds, 'second');
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');
  return formatter.format(Math.round(hours / 24), 'day');
}

function dateDaysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}
