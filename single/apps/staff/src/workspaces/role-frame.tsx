import { useWorkspaceTheme } from './theme.js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { SessionClock } from '@hotelqr/auth-ui/session-clock';
import {
  ArrowLeft,
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  LockKeyhole,
  LogOut,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRoundCheck,
  Warehouse,
  Wallet,
  X,
} from 'lucide-react';
import { accessToken, clearSession, type StaffIdentity } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { DesktopMenuBar, type DesktopMenuGroup } from '../desktop/menu-bar.js';
import { usePosHeaderLayout } from '../desktop/window-header.js';
import { DisplayMode } from '../desktop/display-mode.js';
import { pos } from '../desktop/bridge.js';
import { groupPages, section, workspaceLabel, type Nav } from './navigation.js';
import './role-frame.css';

function read(key: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}
function save(key: string, v: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* session only */
  }
}

export function RoleFrame({
  children,
  finance,
  director = false,
  property,
  hotel,
  user,
  go,
  page,
  nav,
  tools,
  signOut,
  other,
  unread,
  title,
}: {
  children: ReactNode;
  finance: boolean;
  director?: boolean;
  property: string;
  hotel: string;
  user: StaffIdentity;
  go: (id: string) => void;
  page: string;
  nav: Nav[];
  tools: ReactNode;
  signOut: () => Promise<void>;
  other: boolean;
  unread: number;
  title: string;
}) {
  const client = useQueryClient();
  const layout = usePosHeaderLayout();
  const { theme, picker, notice, switchLabel, switchTheme, canSwitch } = useWorkspaceTheme(
    user.id,
    finance ? 'accounts' : 'stores',
  );
  const label = workspaceLabel(user.roles, property, finance, director);
  const otherLabel = workspaceLabel(user.roles, property, !finance);
  const key = label + '.navigation.' + property + '.' + user.id;
  const [collapsed, fold] = useState(() => read(key).includes('collapsed'));
  const [pinned, pin] = useState(() => read(key + '.pins'));
  const [profile, toggle] = useState(false),
    [query, find] = useState(''),
    [busy, setBusy] = useState(false);
  const [online, connect] = useState(navigator.onLine);
  const search = useRef<HTMLDialogElement>(null),
    drawer = useRef<HTMLDialogElement>(null),
    account = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const matches = nav.filter(([id, text]) =>
    (text + ' ' + section(id, finance)).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const groups = groupPages(nav, finance);
  const jump = (id: string) => {
    drawer.current?.close();
    search.current?.close();
    toggle(false);
    go(id);
  };
  const lookup = () => {
    drawer.current?.close();
    toggle(false);
    find('');
    search.current?.showModal();
    search.current?.querySelector('input')?.focus();
  };
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]') && !drawer.current?.open) return;
        e.preventDefault();
        lookup();
      }
    };
    const outside = (e: Event) => {
      if (!account.current?.contains(e.target as Node)) toggle(false);
    };
    const update = () => connect(navigator.onLine);
    window.addEventListener('keydown', keyboard);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    content.current?.focus({ preventScroll: true });
  }, [page]);
  const refresh = async () => {
    setBusy(true);
    try {
      await client.refetchQueries({ type: 'active' });
    } finally {
      setBusy(false);
    }
  };
  // Sidebar, page finder and all three desktop layouts share the same authorised entries.
  const desktopMenu = () => {
    const menu: DesktopMenuGroup[] = [
      {
        label: 'File',
        icon: Building2,
        entries: [
          { label: 'Find a page', icon: Search, run: lookup },
          { label: 'Refresh workspace', icon: RefreshCw, run: () => void refresh() },
          ...(canSwitch ? [{ label: switchLabel, icon: Palette, run: switchTheme }] : []),
          { label: 'Lock terminal', icon: LockKeyhole, run: () => void pos?.lock() },
          { label: 'Sign out', icon: LogOut, run: () => void signOut() },
        ],
      },
    ];
    for (const [name, links] of groups) {
      menu.push({
        label: name,
        icon: links[0]![2],
        entries: links.map(([id, text, icon, count]) => ({
          label: text,
          icon,
          count: id === 'notifications' ? unread : count,
          active: id === page,
          run: () => jump(id),
        })),
      });
    }
    return (
      <DesktopMenuBar
        layout={layout}
        workspaceGroups={menu}
        items={[]}
        search={lookup}
        refresh={() => void refresh()}
        guide={lookup}
        support={false}
        attention={0}
        executive={false}
      />
    );
  };
  const rows = (links: Nav[]) =>
    links.map(([id, text, Icon, count]) => (
      <button
        type="button"
        key={id}
        title={text}
        aria-label={text}
        aria-current={page === id ? 'page' : undefined}
        onClick={() => jump(id)}
      >
        <Icon />
        <span>{text}</span>
        {!!count && <b title={count + ' outstanding requests'}>{count}</b>}
        {id === 'notifications' && unread > 0 && <b>{unread}</b>}
      </button>
    ));
  const side = (mobile = false) => (
    <>
      <div className="rf-brand">
        <button onClick={() => jump('home')} aria-label={hotel + ' dashboard'}>
          <HotelLogo
            hotelName={hotel}
            surface="dark"
            variant={collapsed && !mobile ? 'icon' : 'logo'}
          />
        </button>
        {mobile && (
          <button onClick={() => drawer.current?.close()} aria-label="Close menu">
            <X />
          </button>
        )}
      </div>
      <button
        className="rf-find"
        title="Find a page (Ctrl K)"
        aria-label="Find a page"
        onClick={lookup}
      >
        <Search />
        <span>Find a page</span>
        <kbd>Ctrl K</kbd>
      </button>
      <nav aria-label={label + ' navigation'}>
        {nav.some(([id]) => pinned.includes(id)) && (
          <section>
            <h3>Pinned</h3>
            {rows(nav.filter(([id]) => pinned.includes(id)))}
          </section>
        )}
        {[...groups].map(([name, links]) => (
          <section key={name}>
            <h3>{name}</h3>
            {rows(links)}
          </section>
        ))}
      </nav>
      <div className="rf-foot">
        {other && (
          <Link
            to={finance ? '/stores' : '/accounts'}
            search={{ propertyId: property } as never}
            title={otherLabel}
          >
            {finance ? <Warehouse /> : <Wallet />}
            <span>{otherLabel}</span>
          </Link>
        )}
        {!director && (
          <Link to="/" search={{ operations: 1 }} title="Staff home">
            <ArrowLeft />
            <span>Staff home</span>
          </Link>
        )}
      </div>
    </>
  );
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();
  return (
    <div
      className={'rf' + (collapsed ? ' rf-mini' : '')}
      data-desk={director ? 'director' : finance ? 'accounts' : 'stores'}
      data-work-theme={theme}
      data-pos-header={pos ? layout : undefined}
    >
      <SessionClock request={api} token={accessToken} clear={clearSession} />
      {pos && layout !== 'compact' && desktopMenu()}
      <aside className="rf-side">{side()}</aside>
      <dialog ref={drawer} className="rf-drawer" aria-label={label + ' menu'}>
        <div className="rf-side">{side(true)}</div>
      </dialog>
      <div className="rf-body">
        <header className="rf-header">
          {pos && layout === 'compact' && desktopMenu()}
          <button
            className="rf-collapse"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => {
              fold(!collapsed);
              save(key, collapsed ? [] : ['collapsed']);
            }}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
          <button
            className="rf-mobile"
            aria-label="Open menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <div className="rf-context">
            <strong>
              <Building2 />
              {hotel}
            </strong>
            <small>
              <span>{label}</span>
              <ChevronRight />
              {title}
            </small>
          </div>
          <span className={'rf-connection' + (!online ? ' offline' : '')}>
            {online ? 'Online' : 'Offline'}
          </span>
          <button className="rf-top-search" onClick={lookup} title="Search pages">
            <Search />
            <span>Search pages</span>
          </button>
          <button
            aria-label="Refresh workspace"
            title="Refresh workspace"
            disabled={busy || !online}
            onClick={refresh}
          >
            <RefreshCw className={busy ? 'rf-spin' : ''} />
          </button>
          <button title="My access" aria-label="My access" onClick={() => jump('access')}>
            <UserRoundCheck />
          </button>
          {picker}
          <DisplayMode />
          {nav.some(([id]) => id === 'notifications') && (
            <button
              className="rf-bell"
              aria-label={'Notifications, ' + unread + ' unread'}
              title="Notifications"
              onClick={() => jump('notifications')}
            >
              <Bell />
              {unread > 0 && <b>{unread}</b>}
            </button>
          )}
          <div ref={account} className="rf-account">
            <button
              aria-expanded={profile}
              aria-label="Open profile"
              onClick={() => toggle(!profile)}
            >
              <b>{initials}</b>
              <span>
                {user.name}
                <small>{label}</small>
              </span>
              <ChevronDown />
            </button>
            {profile && (
              <div className="rf-popup">
                <strong>{user.name}</strong>
                <small>
                  {hotel} · {label}
                </small>
                <button
                  type="button"
                  disabled={!canSwitch}
                  onClick={() => {
                    toggle(false);
                    switchTheme();
                  }}
                >
                  <Palette />
                  {switchLabel}
                </button>
                <button onClick={() => jump('access')}>
                  <UserRoundCheck />
                  My access
                </button>
                <button onClick={() => jump('security')}>
                  <ShieldCheck />
                  Account security
                </button>
                {nav.some(([id]) => id === 'my-shifts') && (
                  <button onClick={() => jump('my-shifts')}>
                    <Check />
                    My shifts
                  </button>
                )}
                {pos && (
                  <button onClick={() => void pos?.lock()}>
                    <LockKeyhole />
                    Lock terminal
                  </button>
                )}
                <button onClick={() => void signOut()}>
                  <LogOut />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>
        {notice}
        <div className="rf-content" ref={content} tabIndex={-1}>
          {tools}
          {children}
        </div>
      </div>
      <dialog ref={search} className="rf-search" aria-label="Search workspace pages">
        <div>
          <Search />
          <input
            type="search"
            value={query}
            aria-label="Page name"
            placeholder="Find a page or task"
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches[0]) jump(matches[0][0]);
            }}
          />
          <button aria-label="Close search" onClick={() => search.current?.close()}>
            <X />
          </button>
        </div>
        <p>Pin up to five pages for this workspace.</p>
        {matches.map(([id, text, Icon]) => (
          <div key={id}>
            <button onClick={() => jump(id)}>
              <Icon />
              {text}
              <small>{section(id, finance)}</small>
            </button>
            <button
              aria-pressed={pinned.includes(id)}
              aria-label={(pinned.includes(id) ? 'Unpin ' : 'Pin ') + text}
              onClick={() => {
                const next = pinned.includes(id)
                  ? pinned.filter((x) => x !== id)
                  : [id, ...pinned].slice(0, 5);
                pin(next);
                save(key + '.pins', next);
              }}
            >
              <Pin />
            </button>
          </div>
        ))}
        {!matches.length && <p>No pages match your search.</p>}
      </dialog>
    </div>
  );
}
