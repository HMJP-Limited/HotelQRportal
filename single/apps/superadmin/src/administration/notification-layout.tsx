import { useEffect, useState, type ReactNode } from 'react';
import { Mail, MessageSquare, Webhook, Bell, ArrowUpRight } from 'lucide-react';
import type { OwnerSection } from './navigation-data.js';
import './notification-settings.css';
export const channelPages = [
  {
    section: 'notifications/channels',
    title: 'Notification channels',
    icon: Bell,
    description: 'Manage the connections that keep your hotel informed.',
  },
  {
    section: 'notifications/email',
    title: 'Email settings',
    icon: Mail,
    description: 'Connect your provider, verify delivery and manage your sender identity.',
  },
  {
    section: 'notifications/sms',
    title: 'SMS settings',
    icon: MessageSquare,
    description: 'Configure transactional text messages and verify your sender connection.',
  },
  {
    section: 'notifications/webhooks',
    title: 'Webhook settings',
    icon: Webhook,
    description: 'Connect your hotel events to external systems with signed HTTPS deliveries.',
  },
] as const;
export function NotificationWorkspace({
  page,
  navigate,
  summary,
  children,
}: {
  page: (typeof channelPages)[number]['section'];
  navigate: (s: OwnerSection) => void;
  summary?: [string, ReactNode][];
  children: ReactNode;
}) {
  const item = channelPages.find((p) => p.section === page)!;
  const Icon = item.icon;
  return (
    <div className={'owner-page ntf-workspace ntf-' + page.split('/')[1]}>
      <header className="ntf-hero">
        <div className="ntf-heading">
          <span className="ntf-eyebrow">
            <Icon size={16} aria-hidden="true" />
            Notification settings
          </span>
          <h1>{item.title}</h1>
          <p>{item.description}</p>
        </div>
        <nav aria-label="Notification settings">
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
              <p.icon size={16} aria-hidden="true" />
              {p.title}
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
      </header>
      {children}
    </div>
  );
}
export function NotificationChannelsPage({ navigate }: { navigate: (s: OwnerSection) => void }) {
  return (
    <NotificationWorkspace page="notifications/channels" navigate={navigate}>
      <section className="ntf-panel ntf-channel-grid" aria-label="Available channels">
        {channelPages.slice(1).map((p) => (
          <article key={p.section}>
            <p.icon size={26} aria-hidden="true" />
            <h2>{p.title}</h2>
            <p>{p.description}</p>
            <a
              className="ntf-button"
              href={'/' + p.section}
              onClick={(e) => {
                e.preventDefault();
                navigate(p.section);
              }}
            >
              Open {p.title.toLowerCase()}
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </article>
        ))}
      </section>
      <aside className="ntf-panel">
        <h2>Delivery and preferences</h2>
        <p>
          These connections apply to the selected hotel. Guest SMS requires consent. Reports use
          email and in-app notifications, with recipient permissions and schedules managed
          separately.
        </p>
        <a
          href="/reports/deliveries"
          onClick={(e) => {
            e.preventDefault();
            navigate('reports/deliveries');
          }}
        >
          View report delivery history
        </a>
      </aside>
    </NotificationWorkspace>
  );
}
export function NotificationError({ error }: { error: Error | null }) {
  return error ? (
    <p className="ntf-alert" role="alert">
      {error.message}
    </p>
  ) : null;
}

export function useNotificationDraft() {
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const navigate = (event: Event) => {
      if (!event.defaultPrevented && !window.confirm('Discard unsaved notification settings?'))
        event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    window.addEventListener('hotelqr:before-admin-navigation', navigate);
    return () => {
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('hotelqr:before-admin-navigation', navigate);
    };
  }, [dirty]);
  return () => setDirty(true);
}
