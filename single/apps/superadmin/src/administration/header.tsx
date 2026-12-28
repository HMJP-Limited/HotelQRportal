import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import {
  ArrowUpRight,
  Building2,
  ChevronDown,
  ChevronRight,
  Clock3,
  History,
  Home,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { ReportInbox } from '@hotelqr/report-ui';
import { ownerApi } from '../api.js';
import { navigationGroups, workspaceItems, type OwnerSection } from './navigation-data.js';

interface HeaderActivity {
  id: string;
  action: string;
  actorType: string;
  propertyId: string | null;
  createdAt: string;
}

export function OwnerHeader({
  section,
  title,
  identity,
  properties,
  propertyId,
  onPropertyChange,
  navigate,
  navOpen,
  openNavigation,
  sidebarCollapsed,
  toggleSidebar,
  staffOrigin,
  onRefresh,
  updatedAt,
  activity,
  signOut,
}: {
  section: OwnerSection;
  title: string;
  identity: { name: string; email: string };
  properties: Array<{ id: string; name: string }>;
  propertyId: string;
  onPropertyChange: (id: string) => void;
  navigate: (section: OwnerSection) => void;
  navOpen: boolean;
  openNavigation: () => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  staffOrigin?: string;
  onRefresh: () => Promise<unknown>;
  updatedAt: number;
  activity: HeaderActivity[];
  signOut: () => Promise<void>;
}) {
  const sidebarLabel = sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
  const [panel, setPanel] = useState<'account' | 'activity' | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [height, setHeight] = useState(76);
  const header = useRef<HTMLElement>(null);
  const account = useRef<HTMLDivElement>(null),
    activityRoot = useRef<HTMLDivElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null),
    activityButton = useRef<HTMLButtonElement>(null);
  const previousSection = useRef(section);
  const group = workspaceItems.some((item) => item.section === section)
    ? undefined
    : navigationGroups.find((group) => group.items.some((item) => item.section === section));
  const hotel =
    properties.find((property) => property.id === propertyId)?.name ?? 'Hotel administration';
  const initials =
    identity.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('') || 'HQ';
  const events = activity
    .filter((item) => !item.propertyId || item.propertyId === propertyId)
    .slice(0, 5);

  useEffect(() => {
    const node = header.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setHeight(node.getBoundingClientRect().height));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    setPanel(null);
  }, [navOpen, propertyId]);
  useEffect(() => {
    if (section !== previousSection.current) {
      setPanel(null);
      previousSection.current = section;
    }
  }, [section]);
  useEffect(() => {
    if (!panel) return;
    const root = panel === 'account' ? account.current : activityRoot.current;
    const trigger = panel === 'account' ? accountButton.current : activityButton.current;
    const outside = (event: PointerEvent) => {
      if (!root?.contains(event.target as Node)) setPanel(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPanel(null);
        trigger?.focus();
      }
    };
    const frame = requestAnimationFrame(() =>
      root
        ?.querySelector<HTMLElement>('.owner-header__popover a, .owner-header__popover button')
        ?.focus(),
    );
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [panel]);
  function follow(event: MouseEvent<HTMLAnchorElement>, next: OwnerSection) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    setPanel(null);
    navigate(next);
  }
  const status = !online
    ? 'Offline'
    : refreshError
      ? 'Refresh failed'
      : updatedAt
        ? `Updated ${new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : 'Loading…';
  return (
    <header
      ref={header}
      className="owner-topbar owner-header"
      style={{ '--owner-header-height': `${height}px` } as CSSProperties}
    >
      <button
        type="button"
        className="owner-menu-toggle owner-header__icon"
        aria-label="Menu"
        title="Open navigation"
        aria-haspopup="dialog"
        aria-expanded={navOpen}
        aria-controls="owner-menu-dialog"
        onClick={() => {
          setPanel(null);
          openNavigation();
        }}
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="owner-sidebar-toggle owner-header__icon"
        aria-label={sidebarLabel}
        title={sidebarLabel}
        aria-expanded={!sidebarCollapsed}
        aria-controls="owner-desktop-sidebar"
        onClick={() => {
          setPanel(null);
          toggleSidebar();
        }}
      >
        {sidebarCollapsed ? (
          <PanelLeftOpen size={20} aria-hidden="true" />
        ) : (
          <PanelLeftClose size={20} aria-hidden="true" />
        )}
      </button>
      <div className="owner-header__context">
        <div className="owner-header__property">
          <Building2 size={16} aria-hidden="true" />
          {(section === 'overview' || section === 'finance') && properties.length > 1 ? (
            <span>All {properties.length} hotel properties</span>
          ) : properties.length > 1 ? (
            <select
              aria-label="Selected property"
              value={propertyId}
              onChange={(event) => {
                setPanel(null);
                onPropertyChange(event.target.value);
              }}
            >
              {properties.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
          ) : (
            <span title={hotel}>{hotel}</span>
          )}
        </div>
        <nav className="owner-header__breadcrumbs" aria-label="Breadcrumb">
          <a href="/" aria-label="Command overview" onClick={(event) => follow(event, 'overview')}>
            <Home size={13} aria-hidden="true" />
          </a>
          <ChevronRight size={12} aria-hidden="true" />
          {group && (
            <>
              <span>{group.label}</span>
              <ChevronRight size={12} aria-hidden="true" />
            </>
          )}
          <span aria-current="page" title={title}>
            {title}
          </span>
        </nav>
      </div>
      <div className="owner-header__actions">
        <ReportInbox request={ownerApi} hrefBase="/reports/library" />
        <span
          className={`owner-header__sync${refreshError || !online ? ' is-warning' : ''}`}
          role="status"
        >
          <Clock3 size={13} aria-hidden="true" />
          {status}
        </span>
        <button
          type="button"
          className="owner-header__icon"
          aria-label={busy ? 'Refreshing page' : 'Refresh page'}
          title="Refresh page"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setRefreshError(false);
            try {
              await onRefresh();
            } catch {
              setRefreshError(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <RefreshCw size={18} className={busy ? 'is-spinning' : undefined} aria-hidden="true" />
        </button>
        <div
          ref={activityRoot}
          className="owner-header__popover-root"
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node))
              setPanel((value) => (value === 'activity' ? null : value));
          }}
        >
          <button
            ref={activityButton}
            type="button"
            className={`owner-header__icon${panel === 'activity' ? ' is-active' : ''}`}
            aria-label="Recent activity"
            title="Recent activity"
            aria-haspopup="dialog"
            aria-expanded={panel === 'activity'}
            aria-controls="owner-recent-activity"
            onClick={() => setPanel((value) => (value === 'activity' ? null : 'activity'))}
          >
            <History size={19} aria-hidden="true" />
          </button>
          {panel === 'activity' && (
            <section
              className="owner-header__popover owner-header__activity"
              id="owner-recent-activity"
              role="dialog"
              aria-labelledby="owner-activity-title"
            >
              <div className="owner-header__panel-heading">
                <div>
                  <h2 id="owner-activity-title">Recent activity</h2>
                  <p>Latest recorded hotel actions</p>
                </div>
                <button
                  type="button"
                  aria-label="Close recent activity"
                  onClick={() => {
                    setPanel(null);
                    activityButton.current?.focus();
                  }}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
              {events.length ? (
                <ul>
                  {events.map((item) => (
                    <li key={item.id}>
                      <span className="owner-header__event-icon">
                        <History size={15} aria-hidden="true" />
                      </span>
                      <div>
                        <strong>{item.action.replaceAll('.', ' · ').replaceAll('_', ' ')}</strong>
                        <span>
                          {item.actorType.replaceAll('_', ' ')}
                          <span aria-hidden="true"> · </span>
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="owner-header__empty">No recorded activity for this property yet.</p>
              )}
              <a
                className="owner-header__activity-all"
                href="/access/audit"
                onClick={(event) => follow(event, 'access/audit')}
              >
                View audit history
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </section>
          )}
        </div>
        {staffOrigin && (
          <a className="owner-header__staff" href={staffOrigin}>
            <span>Staff portal</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        )}
        <div
          ref={account}
          className="owner-header__popover-root owner-header__account"
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node))
              setPanel((value) => (value === 'account' ? null : value));
          }}
        >
          <button
            ref={accountButton}
            className="owner-header__profile"
            type="button"
            aria-label={`Account menu for ${identity.name}`}
            aria-haspopup="dialog"
            aria-expanded={panel === 'account'}
            aria-controls="owner-account-menu"
            onClick={() => setPanel((value) => (value === 'account' ? null : 'account'))}
          >
            <span className="owner-header__avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="owner-header__profile-name">
              <strong>{identity.name}</strong>
              <small>Super Admin</small>
            </span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          {panel === 'account' && (
            <section
              className="owner-header__popover owner-header__account-panel"
              id="owner-account-menu"
              role="dialog"
              aria-labelledby="owner-account-title"
            >
              <div className="owner-header__account-identity">
                <span className="owner-header__avatar" aria-hidden="true">
                  {initials}
                </span>
                <div>
                  <h2 id="owner-account-title">{identity.name}</h2>
                  <p>{identity.email}</p>
                  <span>Super Admin</span>
                </div>
              </div>
              <div className="owner-header__account-links">
                <a href="/access/security" onClick={(event) => follow(event, 'access/security')}>
                  <UserRound size={17} aria-hidden="true" />
                  My account & security
                </a>
                <a href="/access/audit" onClick={(event) => follow(event, 'access/audit')}>
                  <ShieldCheck size={17} aria-hidden="true" />
                  Audit history
                </a>
                {staffOrigin && (
                  <a href={staffOrigin}>
                    <ArrowUpRight size={17} aria-hidden="true" />
                    Open Staff Portal
                  </a>
                )}
              </div>
              <button
                type="button"
                className="owner-header__sign-out"
                disabled={signingOut}
                onClick={async () => {
                  setSigningOut(true);
                  setSignOutError(false);
                  try {
                    await signOut();
                  } catch {
                    setSignOutError(true);
                    setSigningOut(false);
                  }
                }}
              >
                <LogOut size={17} aria-hidden="true" />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
              {signOutError && (
                <p className="owner-header__error" role="alert">
                  Could not sign out. Please try again.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      {refreshError && (
        <p className="owner-header__refresh-error" role="alert">
          Could not refresh the page. Your last loaded data is still available. Try again.
        </p>
      )}
    </header>
  );
}
