import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ownerApi } from './api.js';
import { buildOwnerLoginPayload } from './owner-auth-payload.js';
import {
  isHotelSuperAdmin,
  ownerIdentity,
  revokeOwnerSession,
  saveOwnerSession,
  type HotelSuperAdminIdentity,
} from './auth.js';

const GuestOrderingSettings = lazy(() =>
  import('./guest-ordering-settings.js').then((module) => ({
    default: module.GuestOrderingSettings,
  })),
);

type Section = 'overview' | 'operations' | 'team' | 'finance' | 'configuration' | 'audit';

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

interface StaffRecord {
  id: string;
  name: string;
  email: string;
  employeeNumber: string | null;
  jobTitle: string | null;
  department: string | null;
  employmentType: string;
  status: 'invited' | 'active' | 'suspended' | 'inactive';
  lastAuthenticatedAt: string | null;
  roleAssignments: Array<{
    id: string;
    role: string;
    outletId: string | null;
    property: { id: string; name: string };
    outlet: { id: string; nameI18n: Record<string, string> } | null;
  }>;
  _count: { passkeys: number; badges: number };
}

interface StaffDirectory {
  items: StaffRecord[];
  nextCursor: string | null;
  totals: Record<string, number>;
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
        <Brand hotelName={hotelName} />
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
  const [enrollment, setEnrollment] = useState<{ secret: string; provisioningUri: string } | null>(
    null,
  );
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '');
    const password = String(form.get('password') ?? '');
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
        setEnrollment({ secret: setup.secret, provisioningUri: setup.provisioningUri });
        setNeedsMfa(true);
        setMessage('Add the account to your authenticator, then enter its six-digit code.');
        return;
      }
      if (body.error?.code === 'MFA_REQUIRED') {
        setNeedsMfa(true);
        setMessage('Enter your authenticator or one-time recovery code.');
        return;
      }
      if (!response.ok || !body.accessToken || !body.user) {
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
        kicker="Owner security"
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
            if (identity) onAuthenticated(identity);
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
      kicker="Hotel owner sign in"
      title="Open the command centre"
      description="Use the protected owner identity created for this hotel. Staff accounts cannot enter this portal."
    >
      <form className="owner-form" onSubmit={submit} aria-label="Hotel Super Admin sign in">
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
        {needsMfa ? (
          <label>
            Authenticator or recovery code
            <input
              name="mfaCode"
              autoComplete="one-time-code"
              minLength={6}
              maxLength={14}
              required
            />
          </label>
        ) : null}
        {enrollment ? (
          <div className="owner-enrollment">
            <strong>Authenticator setup</strong>
            <code>{enrollment.secret}</code>
            <a href={enrollment.provisioningUri}>Open in authenticator</a>
          </div>
        ) : null}
        {message ? (
          <p className="owner-message" role="alert">
            {message}
          </p>
        ) : null}
        <button type="submit" disabled={busy}>
          {busy ? 'Verifying…' : enrollment ? 'Confirm authenticator' : 'Continue securely'}
        </button>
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
    window.history.pushState({}, '', next === 'overview' ? '/' : `/${next}`);
    setSection(next);
  }

  return (
    <div className="owner-shell">
      <aside className="owner-sidebar">
        <Brand hotelName={overview.data?.properties[0]?.name ?? 'HotelQR'} />
        <div className="owner-sidebar__scope">
          <span>Control scope</span>
          <strong>Single hotel</strong>
          <small>{overview.data?.scope.properties ?? '—'} properties · no tenant switching</small>
        </div>
        <nav aria-label="Hotel Super Admin navigation">
          {(
            [
              ['overview', 'Command overview'],
              ['operations', 'Live operations'],
              ['team', 'Staff & access'],
              ['finance', 'Finance'],
              ['configuration', 'Hotel configuration'],
              ['audit', 'Audit & security'],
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
      </aside>
      <main className="owner-main">
        <header className="owner-topbar">
          <div>
            <span className="owner-presence">Live hotel control</span>
            <strong>{titleFor(section)}</strong>
          </div>
          <div className="owner-topbar__actions">
            {overview.data?.navigation.staffPortalOrigin ? (
              <a href={overview.data.navigation.staffPortalOrigin}>Open Staff Portal</a>
            ) : null}
            {overview.data?.properties.length ? (
              <select
                aria-label="Selected property"
                value={propertyId}
                onChange={(event) => setPropertyId(event.target.value)}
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
            {section === 'team' ? (
              <TeamPanel properties={overview.data.properties} propertyId={propertyId} />
            ) : null}
            {section === 'finance' ? <FinancePanel propertyId={propertyId} /> : null}
            {section === 'configuration' ? (
              <ConfigurationPanel data={overview.data} propertyId={propertyId} />
            ) : null}
            {section === 'audit' ? <AuditPanel propertyId={propertyId} /> : null}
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

function TeamPanel({ properties, propertyId }: { properties: Property[]; propertyId: string }) {
  const queryClient = useQueryClient();
  const [disclosure, setDisclosure] = useState('');
  const directory = useQuery({
    queryKey: ['owner-team', propertyId],
    queryFn: () =>
      ownerApi<StaffDirectory>(`/api/v1/admin/staff?propertyId=${propertyId}&limit=100`),
    enabled: Boolean(propertyId),
  });
  const mutation = useMutation({
    mutationFn: ({
      path,
      method = 'POST',
      body,
    }: {
      path: string;
      method?: string;
      body: unknown;
    }) => ownerApi<{ activationUrl?: string }>(path, { method, body: JSON.stringify(body) }),
    onSuccess: async (result) => {
      if (result?.activationUrl) setDisclosure(result.activationUrl);
      await queryClient.invalidateQueries({ queryKey: ['owner-team', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
  });
  const property = properties.find((item) => item.id === propertyId);

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDisclosure('');
    const data = new FormData(event.currentTarget);
    const outletId = String(data.get('outletId') ?? '');
    mutation.mutate({
      path: '/api/v1/admin/staff/invitations',
      body: {
        propertyId,
        name: String(data.get('name') ?? ''),
        email: String(data.get('email') ?? ''),
        role: String(data.get('role') ?? 'waiter'),
        outletId: outletId || null,
        employmentType: String(data.get('employmentType') ?? 'employee'),
        employeeNumber: null,
        jobTitle: null,
        department: null,
        expiresInHours: 48,
      },
    });
  }

  function changeStatus(person: StaffRecord) {
    const status = person.status === 'active' ? 'suspended' : 'active';
    const reason = window.prompt(
      `Reason to ${status === 'active' ? 'reactivate' : 'suspend'} ${person.name}?`,
    );
    if (reason && reason.trim().length >= 8)
      mutation.mutate({
        path: `/api/v1/admin/staff/${person.id}/status`,
        method: 'PATCH',
        body: { status, reason: reason.trim() },
      });
  }

  return (
    <div className="owner-page">
      <PageHeader
        eyebrow="Staff & access"
        title="You decide who can do what."
        body="Create staff identities, assign the smallest operational scope and end access immediately when required."
      />
      <div className="owner-grid owner-grid--team">
        <Panel title="Invite staff" meta={property?.name ?? ''}>
          <form className="owner-compact-form" onSubmit={invite}>
            <label>
              Full name
              <input name="name" minLength={2} maxLength={160} required />
            </label>
            <label>
              Work email
              <input name="email" type="email" required />
            </label>
            <label>
              Role
              <select name="role" defaultValue="waiter">
                {staffRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Outlet scope
              <select name="outletId" defaultValue="">
                <option value="">Whole property</option>
                {property?.outlets.map((outlet) => (
                  <option key={outlet.id} value={outlet.id}>
                    {localName(outlet.nameI18n)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Employment
              <select name="employmentType">
                <option value="employee">Employee</option>
                <option value="contractor">Contractor</option>
                <option value="temporary">Temporary</option>
                <option value="agency">Agency</option>
              </select>
            </label>
            <button disabled={mutation.isPending}>
              {mutation.isPending ? 'Creating access…' : 'Create staff invitation'}
            </button>
          </form>
          {mutation.isError ? (
            <p className="owner-message" role="alert">
              {mutation.error.message}
            </p>
          ) : null}
          {disclosure ? (
            <div className="owner-disclosure">
              <strong>Transfer this activation link once</strong>
              <code>{disclosure}</code>
              <button onClick={() => void navigator.clipboard.writeText(disclosure)}>
                Copy secure link
              </button>
            </div>
          ) : null}
        </Panel>
        <Panel title="Access posture" meta={`${directory.data?.items.length ?? 0} identities`}>
          <div className="owner-posture">
            {['active', 'invited', 'suspended', 'inactive'].map((status) => (
              <div key={status}>
                <strong>{directory.data?.totals[status] ?? 0}</strong>
                <span>{status}</span>
              </div>
            ))}
          </div>
          <p className="owner-note">
            Hotel Super Admin is the only role that can grant another Hotel Super Admin assignment.
          </p>
        </Panel>
      </div>
      <Panel title="Staff directory" meta="Hotel-owned identities">
        {directory.isLoading ? <PageState>Loading staff identities…</PageState> : null}
        {directory.data?.items.length ? (
          <div className="owner-table-wrap">
            <table className="owner-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Access</th>
                  <th>Status</th>
                  <th>Security</th>
                  <th>Control</th>
                </tr>
              </thead>
              <tbody>
                {directory.data.items.map((person) => (
                  <tr key={person.id}>
                    <td>
                      <strong>{person.name}</strong>
                      <small>{person.email}</small>
                    </td>
                    <td>
                      {person.roleAssignments.map((role) => (
                        <span className="owner-chip" key={role.id}>
                          {roleLabel(role.role)}
                        </span>
                      ))}
                    </td>
                    <td>
                      <Status value={person.status} />
                    </td>
                    <td>
                      <small>
                        {person._count.passkeys} passkeys · {person._count.badges} badges
                      </small>
                    </td>
                    <td>
                      {person.status !== 'invited' ? (
                        <button className="owner-table-action" onClick={() => changeStatus(person)}>
                          {person.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </button>
                      ) : (
                        <span>Awaiting acceptance</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : directory.isSuccess ? (
          <Empty>No staff records in this property.</Empty>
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
  const queryClient = useQueryClient();
  const property = data.properties.find((item) => item.id === propertyId);
  const integrations = useQuery({
    queryKey: ['owner-integrations', propertyId],
    queryFn: () =>
      ownerApi<Record<string, unknown>>(`/api/v1/admin/properties/${propertyId}/integrations`),
    enabled: Boolean(propertyId),
  });
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      ownerApi(`/api/v1/admin/properties/${propertyId}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['owner-overview'] }),
  });
  if (!property) return <PageState>Select a property.</PageState>;
  return (
    <div className="owner-page">
      <PageHeader
        eyebrow="Hotel configuration"
        title="The operating model behind the service."
        body="Control property identity and inspect every outlet and integration in this single-hotel deployment."
      />
      <div className="owner-grid owner-grid--wide">
        <Panel title="Property profile" meta={property.status}>
          <form
            className="owner-compact-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              update.mutate({
                name: String(form.get('name')),
                locale: String(form.get('locale')),
                timeZone: String(form.get('timeZone')),
              });
            }}
          >
            <label>
              Hotel/property name
              <input name="name" defaultValue={property.name} required />
            </label>
            <label>
              Locale
              <input name="locale" defaultValue={property.locale} required />
            </label>
            <label>
              Time zone
              <input name="timeZone" defaultValue={property.timeZone} required />
            </label>
            <label>
              Base currency
              <input value={property.baseCurrency} readOnly />
            </label>
            <button disabled={update.isPending}>Save property profile</button>
          </form>
          {update.isError ? <p className="owner-message">{update.error.message}</p> : null}
        </Panel>
        <Panel title="Integration posture" meta="Property scoped">
          {integrations.isLoading ? <PageState>Checking integrations…</PageState> : null}
          {integrations.data ? <KeyValue value={integrations.data} /> : null}
          <p className="owner-note">
            Credentials are never returned to this browser. Configure provider secrets only through
            the protected integration workflow.
          </p>
        </Panel>
      </div>
      <Suspense fallback={<p role="status">Loading customer ordering settings…</p>}>
        <GuestOrderingSettings propertyId={propertyId} />
      </Suspense>
      <Panel title="Outlet inventory" meta={`${property.outlets.length} outlets`}>
        <PropertyMap properties={[property]} />
      </Panel>
    </div>
  );
}

function AuditPanel({ propertyId }: { propertyId: string }) {
  const audit = useQuery({
    queryKey: ['owner-audit', propertyId],
    queryFn: () =>
      ownerApi<AuditEntry[]>(`/api/v1/admin/audit?propertyId=${propertyId}&limit=200&offset=0`),
    enabled: Boolean(propertyId),
  });
  return (
    <div className="owner-page">
      <PageHeader
        eyebrow="Audit & security"
        title="Full control remains fully accountable."
        body="Every sensitive configuration, finance, staff and operating action is retained in the hotel audit trail."
      />
      <Panel title="Audit trail" meta="Newest 200 events">
        {audit.isLoading ? <PageState>Loading audit history…</PageState> : null}
        {audit.data?.length ? (
          <ActivityList entries={audit.data} />
        ) : audit.isSuccess ? (
          <Empty>No audit events for this property.</Empty>
        ) : null}
      </Panel>
    </div>
  );
}

function Brand({ hotelName }: { hotelName: string }) {
  return (
    <div className="owner-brand">
      <span aria-hidden="true">HQ</span>
      <div>
        <strong>{hotelName}</strong>
        <small>Super Admin</small>
      </div>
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

function KeyValue({ value }: { value: Record<string, unknown> }) {
  const entries = Object.entries(value).filter(
    ([, item]) => typeof item !== 'object' || item === null,
  );
  return (
    <dl className="owner-key-value">
      {entries.map(([key, item]) => (
        <div key={key}>
          <dt>{humanize(key)}</dt>
          <dd>{item === null || item === '' ? 'Not configured' : String(item)}</dd>
        </div>
      ))}
    </dl>
  );
}

function PageState({ children, tone }: { children: ReactNode; tone?: 'error' }) {
  return <div className={`owner-page-state ${tone ? 'is-error' : ''}`}>{children}</div>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="owner-empty">{children}</p>;
}

function sectionFromPath(): Section {
  const value = window.location.pathname.split('/').filter(Boolean)[0];
  return ['operations', 'team', 'finance', 'configuration', 'audit'].includes(value ?? '')
    ? (value as Section)
    : 'overview';
}

function titleFor(section: Section) {
  return {
    overview: 'Command overview',
    operations: 'Live operations',
    team: 'Staff & access',
    finance: 'Finance',
    configuration: 'Hotel configuration',
    audit: 'Audit & security',
  }[section];
}

function navIcon(section: Section) {
  return {
    overview: '◫',
    operations: '◉',
    team: '◇',
    finance: '₦',
    configuration: '⌘',
    audit: '✓',
  }[section];
}

function localName(value: Record<string, string>) {
  return value.en ?? value['en-NG'] ?? Object.values(value)[0] ?? 'Outlet';
}

function roleLabel(value: string) {
  if (value === 'group_admin') return 'Hotel Super Admin';
  return humanize(value);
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

const staffRoles = [
  'property_admin',
  'manager',
  'front_desk',
  'waiter',
  'kitchen',
  'bar',
  'runner',
  'group_admin',
];
