import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { LogOut, Search, ShieldCheck, X, ArrowUpRight } from 'lucide-react';
import { HotelLogo, useHotelBrand } from '@hotelqr/auth-ui/brand';
import { OwnerNavigation } from './navigation.js';
import {
  matchesNavigation,
  navigationGroups,
  workspaceItems,
  type OwnerNavItem,
  type OwnerSection,
} from './navigation-data.js';

export function OwnerSidebar({
  section,
  hotelName,
  identity,
  open,
  onOpen,
  collapsed,
  expand,
  close,
  navigate,
  signOut,
  staffOrigin,
}: {
  section: OwnerSection;
  hotelName: string;
  identity: { name: string; email: string };
  open: boolean;
  onOpen: () => void;
  collapsed: boolean;
  expand: () => void;
  close: () => void;
  navigate: (section: OwnerSection) => void;
  signOut: () => Promise<void>;
  staffOrigin?: string;
}) {
  const name = useHotelBrand()?.hotelName ?? hotelName;
  const shortcutLabel = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  const [query, setQuery] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const focusSearch = useRef(false);
  useEffect(() => setQuery(''), [section]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]:not(.owner-nav-dialog)')
      ) {
        event.preventDefault();
        const mobile = window.matchMedia('(max-width: 1000px)').matches;
        if (!mobile && collapsed) {
          focusSearch.current = true;
          expand();
        } else if (mobile && !open) {
          focusSearch.current = true;
          onOpen();
        } else search.current?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [onOpen, open, collapsed, expand]);
  useEffect(() => {
    if (focusSearch.current && search.current?.getClientRects().length) {
      focusSearch.current = false;
      search.current?.focus();
    }
  }, [open, collapsed]);
  useEffect(() => {
    // Fonts and the managed logo can settle after the first frame. Keep a deep
    // link visible while layout settles, then give scrolling back to the user.
    const list = scroll.current;
    const root = list?.parentElement;
    if (!list || !root) return;
    let frame = 0;
    const reveal = () => {
      const active = list.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active?.getClientRects().length) return;
      const item = active.getBoundingClientRect(),
        bounds = list.getBoundingClientRect();
      if (item.bottom > bounds.bottom || item.top < bounds.top)
        list.scrollTop += item.top - bounds.top - bounds.height / 2 + item.height / 2;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(list);
    if (list.firstElementChild) observer.observe(list.firstElementChild);
    const stop = () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
    root.addEventListener('pointerdown', stop);
    root.addEventListener('wheel', stop, { passive: true });
    root.addEventListener('keydown', stop);
    schedule();
    return () => {
      stop();
      root.removeEventListener('pointerdown', stop);
      root.removeEventListener('wheel', stop);
      root.removeEventListener('keydown', stop);
    };
  }, [section, open]);

  function follow(event: MouseEvent<HTMLAnchorElement>, next: OwnerSection) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    navigate(next);
  }
  function itemLink(item: OwnerNavItem) {
    const Icon = item.icon;
    const active =
      section === item.section ||
      (section === 'team' && item.section === 'access/staff') ||
      (section === 'audit' && item.section === 'access/audit');
    return (
      <a
        key={item.section}
        href={item.section === 'overview' ? '/' : `/${item.section}`}
        className={`owner-nav-link${active ? ' is-active' : ''}`}
        aria-current={active ? 'page' : undefined}
        onClick={(event) => follow(event, item.section)}
      >
        <Icon aria-hidden="true" size={18} strokeWidth={1.75} />
        <span>{item.label}</span>
        {active && <span className="owner-nav-link__marker" aria-hidden="true" />}
      </a>
    );
  }
  const workspaces = workspaceItems.filter((item) => !item.section.includes('/'));
  const groups = [
    { id: 'workspace', label: 'Workspace', items: workspaces },
    ...navigationGroups.filter((group) => group.id === 'ai'),
    {
      id: 'quick-access',
      label: 'Quick Access',
      items: workspaceItems.filter((item) => item.section.includes('/')),
    },
    ...navigationGroups.filter((group) => group.id !== 'ai'),
  ];
  const matchedGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => matchesNavigation(item, query)),
    }))
    .filter((group) => group.items.length > 0);
  const count = matchedGroups.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <OwnerNavigation open={open} close={close}>
      <div className="owner-sidebar__header">
        <a
          className="owner-sidebar__brand"
          href="/"
          aria-label={`${name} · Command overview`}
          onClick={(event) => follow(event, 'overview')}
        >
          <HotelLogo hotelName={name} surface="dark" />
        </a>
      </div>
      <div className="owner-sidebar__search">
        <Search size={17} aria-hidden="true" />
        <input
          ref={search}
          aria-label="Find a page"
          aria-keyshortcuts="Control+K Meta+K"
          placeholder="Find a page…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (scroll.current) scroll.current.scrollTop = 0;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              event.stopPropagation();
              setQuery('');
            }
          }}
          type="search"
          autoComplete="off"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear page search"
            onClick={() => {
              setQuery('');
              search.current?.focus();
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        ) : (
          <kbd aria-hidden="true">{shortcutLabel}</kbd>
        )}
      </div>
      <div className="owner-sidebar__scroll" ref={scroll}>
        <nav id="owner-navigation" aria-label="Hotel Super Admin navigation">
          {matchedGroups.map((group) => (
            <section
              className="owner-navigation-group"
              key={group.id}
              aria-labelledby={`owner-group-${group.id}`}
            >
              <h2 id={`owner-group-${group.id}`} className="owner-navigation-group__label">
                {group.label}
              </h2>
              <div className="owner-navigation-group__items">{group.items.map(itemLink)}</div>
            </section>
          ))}
          {query.trim() && (
            <p className="owner-nav-results" role="status">
              {count
                ? `${count} ${count === 1 ? 'page' : 'pages'} found`
                : 'No matching pages. Try “staff”, “payments” or “theme”.'}
            </p>
          )}
        </nav>
      </div>
      <footer className="owner-sidebar__footer">
        {staffOrigin && (
          <a className="owner-sidebar__staff" href={staffOrigin}>
            <span>Open Staff Portal</span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        )}
        <div className="owner-sidebar__account-row">
          <a
            className="owner-sidebar__profile"
            href="/access/security"
            aria-label={`Account security for ${identity.name}`}
            onClick={(event) => follow(event, 'access/security')}
          >
            <ShieldCheck size={18} aria-hidden="true" />
            <span>
              <strong>Account security</strong>
              <small>Manage your sign-in</small>
            </span>
          </a>
          <button
            type="button"
            className="owner-sidebar__logout"
            aria-label={signingOut ? 'Signing out' : 'Sign out'}
            title="Sign out"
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
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
        {signOutError && (
          <p className="owner-sidebar__error" role="alert">
            Could not sign out. Please try again.
          </p>
        )}
      </footer>
    </OwnerNavigation>
  );
}
