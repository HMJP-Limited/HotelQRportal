import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useId, useState, type ReactNode, type InputHTMLAttributes } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Mail,
  FileText,
  SlidersHorizontal,
  History,
  Smartphone,
  MessageSquare,
  Webhook,
  Bell,
  ArrowUpRight,
  ArrowRight,
  Check,
  ShieldCheck,
  Eye,
  EyeOff,
  RefreshCw,
  AlertCircle,
  Inbox,
  type LucideIcon,
} from 'lucide-react';
import type { ReportEmailView, SmsChannelView } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { useSettingsGuard } from './settings-studio.js';
import type { OwnerSection } from './navigation-data.js';
import './notification-settings.css';
export const channelPages = [
  {
    section: 'notifications/greetings',
    title: 'Greetings & Celebrations',
    short: 'Greetings',
    icon: Mail,
    description: 'Plan staff and guest greetings, share cards and check delivery.',
  },
  {
    section: 'notifications/channels',
    title: 'Notification channels',
    short: 'Overview',
    icon: Bell,
    description: 'One place to connect, verify and manage your hotel’s notification channels.',
  },
  {
    section: 'notifications/email',
    title: 'Email settings',
    short: 'Email',
    icon: Mail,
    description: 'Manage your sender, provider connection and verified email delivery.',
  },
  {
    section: 'notifications/sms',
    title: 'SMS settings',
    short: 'SMS',
    icon: MessageSquare,
    description: 'Connect your text messaging service and verify receipt before enabling delivery.',
  },
  {
    section: 'notifications/webhooks',
    title: 'Webhook settings',
    short: 'Webhooks',
    icon: Webhook,
    description: 'Manage signed event connections and investigate delivery activity.',
  },
  {
    section: 'notifications/templates',
    title: 'Message templates',
    short: 'Templates',
    icon: FileText,
    description: 'Publish safe message templates for every supported event and channel.',
  },
  {
    section: 'notifications/rules',
    title: 'Event rules',
    short: 'Rules',
    icon: SlidersHorizontal,
    description: 'Choose delivery channels and verified staff recipients for hotel events.',
  },
  {
    section: 'notifications/history',
    title: 'Delivery history',
    short: 'History',
    icon: History,
    description:
      'Review email, SMS and push outcomes, inspect attempts and safely retry eligible deliveries.',
  },
] as const;
export function NotificationWorkspace({
  page,
  navigate,
  summary,
  actions,
  children,
}: {
  page: (typeof channelPages)[number]['section'];
  navigate: (s: OwnerSection) => void;
  summary?: [string, ReactNode][];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const item = channelPages.find((p) => p.section === page)!;
  return (
    <div className={'owner-page ntf-workspace ntf-' + page.split('/')[1]}>
      <header className="ntf-hero">
        <div className="ntf-heading">
          <span className="ntf-eyebrow">Communication centre</span>
          <h1>{item.title}</h1>
          <p>{item.description}</p>
        </div>
        {actions && <div className="ntf-actions">{actions}</div>}
      </header>
      <nav className="ntf-navigation" aria-label="Notification settings">
        {channelPages.map((p) => (
          <a
            key={p.section}
            href={'/' + p.section}
            aria-current={page === p.section ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate(p.section);
            }}
          >
            <p.icon size={17} aria-hidden="true" />
            {p.short}
          </a>
        ))}
      </nav>
      {summary && (
        <dl className="ntf-summary">
          {summary.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </div>
  );
}
export function NotificationPanel({
  title,
  description,
  icon: Icon,
  step,
  aside,
  children,
  id,
  className = '',
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  step?: string;
  aside?: ReactNode;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <section id={id} className={'ntf-panel ' + className}>
      <header className="ntf-panel-heading">
        {Icon && (
          <span className="ntf-icon">
            <Icon size={20} aria-hidden="true" />
          </span>
        )}
        <div>
          {step && <span className="ntf-kicker">{step}</span>}
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {aside && <div className="ntf-panel-aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}
export function NotificationStatus({
  children,
  ready = false,
}: {
  children: ReactNode;
  ready?: boolean;
}) {
  return (
    <span className={'ntf-status' + (ready ? ' is-ready' : '')}>
      <span aria-hidden="true" />
      {children}
    </span>
  );
}
export function NotificationNotice({ children }: { children: ReactNode }) {
  return (
    <p className="ntf-notice" role="status">
      <Check size={17} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
export function NotificationError({ error }: { error: Error | null }) {
  return error ? (
    <p className="ntf-alert" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{error.message}</span>
    </p>
  ) : null;
}
export function NotificationLoading({ label = 'Loading saved settings…' }: { label?: string }) {
  return <LoadingSkeleton label={label} />;
}
export function NotificationEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ntf-empty">
      <span className="ntf-icon">
        <Inbox size={24} aria-hidden="true" />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function NotificationSetup({
  connected,
  verified,
  enabled,
}: {
  connected: boolean;
  verified: boolean;
  enabled: boolean;
}) {
  return (
    <ol className="ntf-setup" aria-label="Channel setup progress">
      {[
        { name: 'Connect provider', detail: 'Save your sender and credentials', done: connected },
        { name: 'Verify receipt', detail: 'Send a test and confirm the code', done: verified },
        { name: 'Enable delivery', detail: 'Switch on the verified connection', done: enabled },
      ].map((s, i) => (
        <li key={s.name} className={s.done ? 'is-complete' : ''}>
          <span className="ntf-step-number" aria-hidden="true">
            {s.done ? <Check size={16} /> : i + 1}
          </span>
          <div>
            <strong>
              {s.name}
              {s.done && <span className="ntf-sr-only"> · Complete</span>}
            </strong>
            <small>{s.detail}</small>
          </div>
        </li>
      ))}
    </ol>
  );
}
export function NotificationSecret({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <div className="ntf-secret-field">
      <label htmlFor={id}>{label}</label>
      <div className="ntf-secret-input">
        <input
          {...props}
          id={id}
          type={show ? 'text' : 'password'}
          aria-describedby={hint ? id + '-hint' : undefined}
        />
        <button
          type="button"
          aria-label={(show ? 'Hide ' : 'Show ') + label.toLowerCase()}
          aria-pressed={show}
          onClick={() => setShow(!show)}
        >
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  );
}
export function NotificationSaveBar({
  dirty,
  busy,
  label,
  reset,
}: {
  dirty: boolean;
  busy: boolean;
  label: string;
  reset: () => void;
}) {
  return (
    <div className="ntf-save-bar">
      <span>
        <span className={'ntf-draft-dot' + (dirty ? ' is-dirty' : '')} aria-hidden="true" />
        {busy ? 'Saving your changes…' : dirty ? 'Unsaved changes' : 'Saved connection settings'}
      </span>
      <div className="ntf-actions">
        <button type="button" disabled={!dirty || busy} onClick={reset}>
          Discard changes
        </button>
        <button className="ntf-primary" disabled={busy}>
          {busy ? 'Saving…' : label}
        </button>
      </div>
    </div>
  );
}
export function useNotificationDraft(busy = false, onChange?: (dirty: boolean) => void) {
  const [dirty, setDirty] = useState(false);
  useSettingsGuard(dirty, busy);
  return {
    dirty,
    mark: () => {
      setDirty(true);
      onChange?.(true);
    },
    clear: () => {
      setDirty(false);
      onChange?.(false);
    },
  };
}
const formatDate = (date: string | null | undefined) =>
  date
    ? new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not yet verified';
export { formatDate as notificationDate };
export function NotificationChannelsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const email = useQuery({
    queryKey: ['report-channel', propertyId],
    retry: 1,
    queryFn: ({ signal }) =>
      ownerApi<ReportEmailView>(`/api/v1/reports/properties/${propertyId}/channel`, { signal }),
  });
  const sms = useQuery({
    queryKey: ['sms-channel', propertyId],
    retry: 1,
    queryFn: ({ signal }) =>
      ownerApi<SmsChannelView>(`/api/v1/admin/properties/${propertyId}/notifications/sms`, {
        signal,
      }),
  });
  const webhooks = useQuery({
    queryKey: ['notification-webhooks', propertyId],
    retry: 1,
    queryFn: ({ signal }) =>
      ownerApi<{ id: string; status: string }[]>(
        `/api/v1/admin/properties/${propertyId}/webhooks`,
        { signal },
      ),
  });
  const catalogue = useQuery({
    queryKey: ['notification-catalogue', propertyId],
    queryFn: ({ signal }) =>
      ownerApi<{ push: { configured: boolean; subscriptions: number } }>(
        `/api/v1/admin/properties/${propertyId}/notifications/catalogue`,
        { signal },
      ),
    retry: 1,
  });
  const cards = [
    {
      ...channelPages[1],
      query: email,
      enabled: email.data?.enabled,
      detail: email.data?.fromEmail || 'Add a sender to get started.',
      provider: email.data?.provider?.toUpperCase() || 'SMTP · Resend · Brevo',
      label: email.data?.enabled
        ? 'Enabled'
        : email.data?.testedAt && email.data.testedRevision === email.data.revision
          ? 'Verified · delivery off'
          : 'Setup required',
    },
    {
      ...channelPages[2],
      query: sms,
      enabled: sms.data?.enabled,
      detail: sms.data?.config.senderId || 'Set your approved sender ID.',
      provider: sms.data
        ? { termii: 'Termii', twilio: 'Twilio', africastalking: 'Africa’s Talking' }[
            sms.data.provider
          ]
        : 'Termii · Twilio · Africa’s Talking',
      label:
        sms.data?.source === 'environment'
          ? 'Deployment settings'
          : sms.data?.enabled
            ? 'Enabled'
            : sms.data?.verified
              ? 'Verified · delivery off'
              : 'Setup required',
    },
    {
      ...channelPages[3],
      query: webhooks,
      enabled: webhooks.data?.some((r) => r.status === 'active'),
      detail: webhooks.data
        ? `${webhooks.data.length} endpoints · ${webhooks.data.filter((r) => r.status === 'active').length} active`
        : 'Connect an external system.',
      provider: 'Signed HTTPS events',
      label: webhooks.data?.some((r) => r.status === 'active')
        ? 'Active'
        : webhooks.data?.length
          ? 'Delivery off'
          : 'No endpoints',
    },
  ];
  return (
    <NotificationWorkspace
      page="notifications/channels"
      navigate={navigate}
      actions={
        <button
          onClick={() => {
            void email.refetch();
            void sms.refetch();
            void webhooks.refetch();
            void catalogue.refetch();
          }}
          disabled={cards.some((c) => c.query.isFetching)}
        >
          <RefreshCw size={16} aria-hidden="true" />
          Refresh status
        </button>
      }
    >
      <section className="ntf-channel-grid" aria-label="Available channels">
        {cards.map((c) => (
          <article className="ntf-panel ntf-channel-card" key={c.section}>
            <div className="ntf-card-top">
              <span className="ntf-icon">
                <c.icon size={22} aria-hidden="true" />
              </span>
              <NotificationStatus ready={Boolean(c.enabled) && !c.query.isError}>
                {c.query.isError ? 'Status unavailable' : c.query.isPending ? 'Loading…' : c.label}
              </NotificationStatus>
            </div>
            <h2>{c.short}</h2>
            <p>{c.description}</p>
            <div className="ntf-channel-identity">
              <strong>{c.provider}</strong>
              <small>
                {c.query.isError ? 'Open settings to retry the connection status.' : c.detail}
              </small>
            </div>
            <a
              className="ntf-button"
              href={'/' + c.section}
              onClick={(e) => {
                e.preventDefault();
                navigate(c.section);
              }}
            >
              Open {c.title.toLowerCase()}
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          </article>
        ))}
        <article className="ntf-panel ntf-channel-card">
          <div className="ntf-card-top">
            <span className="ntf-icon">
              <Smartphone size={22} aria-hidden="true" />
            </span>
            <NotificationStatus ready={catalogue.data?.push?.configured}>
              {catalogue.isError
                ? 'Status unavailable'
                : catalogue.isPending
                  ? 'Loading…'
                  : catalogue.data?.push?.configured
                    ? 'Configured'
                    : 'Not configured'}
            </NotificationStatus>
          </div>
          <h2>Push</h2>
          <p>
            Browser notifications for guests who grant permission. Event rules select which updates
            are sent.
          </p>
          <div className="ntf-channel-identity">
            <strong>Web Push</strong>
            <small>{catalogue.data?.push?.subscriptions ?? 0} active browser subscriptions</small>
          </div>
          <a
            className="ntf-button"
            href="/notifications/rules"
            onClick={(e) => {
              e.preventDefault();
              navigate('notifications/rules');
            }}
          >
            Manage push event rules
            <ArrowRight size={16} aria-hidden="true" />
          </a>
        </article>
      </section>
      <div className="ntf-two-column">
        <NotificationPanel
          title="A clear path to delivery"
          icon={ShieldCheck}
          description="Verify each connection before putting it to work."
        >
          <ol className="ntf-guidance-list">
            <li>
              <strong>1. Connect</strong>
              <span>Choose a provider, add credentials and save your sender.</span>
            </li>
            <li>
              <strong>2. Verify</strong>
              <span>Send a test and confirm its receipt. Set up signatures for webhooks.</span>
            </li>
            <li>
              <strong>3. Deliver</strong>
              <span>Enable the channel, then monitor delivery activity.</span>
            </li>
          </ol>
          <p className="ntf-helper">
            Guest text messages require SMS consent. In-app report notifications follow each
            recipient’s report permissions.
          </p>
        </NotificationPanel>
        <NotificationPanel
          title="Reports & delivery"
          icon={Bell}
          description="Manage who receives reports and when they arrive."
        >
          <div className="ntf-link-list">
            {[
              ['reports/recipients', 'Report recipients', 'Permissions and delivery preferences'],
              ['reports/schedules', 'Report schedules', 'Daily through annual reporting'],
              ['notifications/history', 'All notification history', 'Email, SMS and push outcomes'],
              [
                'reports/deliveries',
                'Report delivery history',
                'Investigate report delivery outcomes',
              ],
            ].map(([section, title, desc]) => (
              <a
                key={section}
                href={'/' + section}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(section as OwnerSection);
                }}
              >
                <span>
                  <strong>{title}</strong>
                  <small>{desc}</small>
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </a>
            ))}
          </div>
        </NotificationPanel>
      </div>
    </NotificationWorkspace>
  );
}
