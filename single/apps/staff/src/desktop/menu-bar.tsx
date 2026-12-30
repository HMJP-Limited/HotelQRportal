import { menuOrder } from '../workspaces/navigation.js';
import { Link, useRouterState } from '@tanstack/react-router';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Eye,
  LockKeyhole,
  KeyRound,
  Maximize,
  Menu,
  MessageSquare,
  Monitor,
  MonitorCog,
  RefreshCw,
  Search,
  Settings2,
  Store,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { PosHeaderLayout } from '@hotelqr/contracts';
import { sidebarGroup, type StaffNavItem } from '../lib/staff-navigation.js';
import { pos } from './bridge.js';
import { captionId } from './window-header.js';
import './menu-bar.css';

type Command = {
  active?: boolean;
  count?: number;
  label: string;
  icon: LucideIcon;
  run: () => void;
};
type Entry = StaffNavItem | Command;
export type DesktopMenuGroup = { label: string; icon: LucideIcon; entries: Entry[] };
const openButton = (label: string) =>
  document
    .querySelector<HTMLButtonElement>('.staff-topbar button[aria-label="' + label + '"]')
    ?.click();

export function DesktopMenuBar({
  workspaceGroups,
  layout,
  items,
  guide,
  search,
  refresh,
  support,
  attention,
  executive,
}: {
  workspaceGroups?: DesktopMenuGroup[];
  layout: PosHeaderLayout;
  items: StaffNavItem[];
  guide: () => void;
  search: () => void;
  refresh: () => void;
  support: boolean;
  attention: number;
  executive: DesktopMenuGroup;
}) {
  const ops = ['Operations', 'Breakfast'];
  const finance = ['Accounting', 'Finance & reports'];
  const groups: DesktopMenuGroup[] = workspaceGroups
    ? workspaceGroups.filter((g) => g.entries.length)
    : [
        {
          label: 'File',
          icon: UserRound,
          entries: [
            ...items.filter((item) => item.to === '/security'),
            ...(pos?.practice
              ? []
              : [
                  {
                    label: 'My PIN & profile',
                    icon: KeyRound,
                    run: () => openButton('My PIN & profile'),
                  },
                ]),
            { label: 'Lock terminal', icon: LockKeyhole, run: () => openButton('Lock terminal') },
          ],
        },
        {
          label: 'Orders',
          icon: ClipboardList,
          entries: [
            ...items.filter(
              (item) =>
                sidebarGroup(item) === 'Orders & payments' &&
                item.to !== '/assisted-orders/cashier',
            ),
          ],
        },
        {
          label: 'Split Orders',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'Split Orders'),
        },
        executive,
        {
          label: 'Operations',
          icon: Store,
          entries: items.filter(
            (item) => ops.includes(sidebarGroup(item)) && item.to !== '/security',
          ),
        },
        {
          label: 'Finance',
          icon: Wallet,
          entries: items.filter(
            (item) =>
              finance.includes(sidebarGroup(item)) || item.to === '/assisted-orders/cashier',
          ),
        },
        {
          label: 'Transaction Centre',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'Transaction Centre'),
        },
        {
          label: 'Outlet stock',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'Outlet stock'),
        },
        {
          label: 'Credentials',
          icon: KeyRound,
          entries: items.filter((i) => sidebarGroup(i) === 'Credentials'),
        },
        {
          label: 'My shift',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'My shift'),
        },
        {
          label: 'Shifts & team',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'Shifts & team'),
        },
        {
          label: 'God View',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'God View'),
        },
        {
          label: 'Tax & Compliance',
          icon: ClipboardList,
          entries: items.filter((i) => sidebarGroup(i) === 'Tax & Compliance'),
        },
        {
          label: 'Management',
          icon: Settings2,
          entries: items.filter(
            (item) =>
              ![
                ...ops,
                ...finance,
                'Credentials',
                'Outlet stock',
                'Tax & Compliance',
                'My shift',
                'Shifts & team',
                'God View',
                'Transaction Centre',
                'Orders & payments',
              ].includes(sidebarGroup(item)) && item.to !== '/security',
          ),
        },
        {
          label: 'View',
          icon: Eye,
          entries: [
            { label: 'Find a page', icon: Search, run: search },
            { label: 'Refresh workspace', icon: RefreshCw, run: refresh },
            {
              label: 'Toggle full screen',
              icon: Maximize,
              run: () => {
                void pos?.fullscreen();
              },
            },
            { label: 'POS terminal', icon: MonitorCog, run: () => openButton('POS terminal') },
          ],
        },
        {
          label: 'Help',
          icon: BookOpen,
          entries: [
            { label: 'Staff guide', icon: BookOpen, run: guide },
            ...(support
              ? [
                  {
                    label: 'Staff support',
                    icon: MessageSquare,
                    run: () => openButton('Staff support'),
                  },
                ]
              : []),
          ],
        },
      ].filter((group) => group.entries.length);

  if (!workspaceGroups) {
    const order = menuOrder(groups.map((g) => g.label));
    groups.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  }
  const breakpoint = workspaceGroups
    ? 420 +
      groups.reduce((n, g) => n + 46 + g.label.length * 8, 0) +
      (layout === 'title_bar' ? 138 : 0)
    : (layout === 'title_bar' ? 1510 : 1370) + (executive.entries.length ? 156 : 0);
  const title = layout === 'title_bar';
  const inline = layout === 'compact';
  const [narrow, setNarrow] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const frame = title ? document.getElementById(captionId) : null;
  const compact = inline || narrow;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const [active, select] = useState<string | null>(null);
  const [selected, choose] = useState('Operations');
  const [expanded, expand] = useState(false);
  const [focused, setFocused] = useState('File');

  useEffect(() => {
    const media = matchMedia('(max-width: ' + breakpoint + 'px)');
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [breakpoint]);
  useEffect(() => {
    select(null);
    expand(false);
  }, [pathname, compact, layout]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) {
        select(null);
        expand(false);
      }
    }
    function shortcut(event: globalThis.KeyboardEvent) {
      if (!event.altKey || event.key !== 'F10' || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      root.current?.querySelector<HTMLElement>('[data-menu-top]')?.focus();
    }
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', shortcut);
    };
  }, []);

  function focusTop(name: string) {
    const index = groups.findIndex((group) => group.label === name);
    setFocused(name);
    root.current?.querySelectorAll<HTMLElement>('[data-menu-top]')[index]?.focus();
  }
  function focusPanel(container: string, last = false) {
    requestAnimationFrame(() => {
      const rows = root.current?.querySelectorAll<HTMLElement>(container);
      rows?.[last ? rows.length - 1 : 0]?.focus();
    });
  }
  function dismiss() {
    if (compact) launcher.current?.focus();
    else if (active) focusTop(active);
    select(null);
    expand(false);
  }

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (event.key === 'Escape' && (expanded || active)) {
      event.preventDefault();
      dismiss();
      return;
    }
    const column = target.closest<HTMLElement>('[data-menu-column]');
    const down = event.key === 'ArrowDown';
    const up = event.key === 'ArrowUp';
    const home = event.key === 'Home';
    const end = event.key === 'End';
    if (column && (down || up || home || end)) {
      const rows = Array.from(column.querySelectorAll<HTMLElement>('[role=menuitem]'));
      const at = rows.indexOf(target);
      event.preventDefault();
      const next = home
        ? 0
        : end
          ? rows.length - 1
          : (at + (down ? 1 : -1) + rows.length) % rows.length;
      rows[next]?.focus();
    } else if (target === launcher.current && (down || up)) {
      event.preventDefault();
      expand(true);
      focusPanel('.pos-compact-groups button', up);
    } else if (!compact) {
      const anchor = target.closest<HTMLElement>('[data-menu-group]')?.dataset.menuGroup;
      const index = groups.findIndex((group) => group.label === anchor);
      if (index < 0) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || home || end) {
        event.preventDefault();
        const next = home
          ? 0
          : end
            ? groups.length - 1
            : (index + (event.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length;
        const label = groups[next]!.label;
        focusTop(label);
        if (active) select(label);
      } else if (down || up) {
        event.preventDefault();
        select(anchor!);
        focusPanel('.pos-menu-panel [role=menuitem]', up);
      }
    } else if (column?.dataset.menuColumn === 'groups' && event.key === 'ArrowRight') {
      event.preventDefault();
      choose(target.dataset.groupLabel ?? selected);
      focusPanel('.pos-compact-items [role=menuitem]');
    } else if (column?.dataset.menuColumn === 'items' && event.key === 'ArrowLeft') {
      event.preventDefault();
      root.current?.querySelector<HTMLElement>('.pos-compact-groups [aria-pressed=true]')?.focus();
    }
  }

  function entries(group: DesktopMenuGroup) {
    return group.entries.map((entry) =>
      'to' in entry ? (
        <Link
          key={entry.to}
          role="menuitem"
          tabIndex={compact ? 0 : -1}
          to={entry.to}
          search={entry.propertyId ? { propertyId: entry.propertyId } : undefined}
          activeOptions={{ exact: true, includeSearch: false }}
          onClick={dismiss}
        >
          <entry.icon size={16} aria-hidden /> {entry.label}
        </Link>
      ) : (
        <button
          key={entry.label}
          aria-current={entry.active ? 'page' : undefined}
          role="menuitem"
          tabIndex={compact ? 0 : -1}
          type="button"
          onClick={() => {
            dismiss();
            entry.run();
          }}
        >
          <entry.icon size={16} aria-hidden /> {entry.label}
          {!!entry.count && <span className="pos-menu-attention">{entry.count}</span>}
          {inline && entry.run === search && version}
        </button>
      ),
    );
  }

  const section = groups.find((group) => group.label === selected) ?? groups[0]!;
  const hasAttention = support && !!attention;
  const badge = hasAttention && (
    <span className="pos-menu-attention" aria-label={attention + ' items need attention'}>
      {attention}
    </span>
  );
  const version = (
    <span className="pos-menu-version" dir="ltr">
      LadyLynx POS v{pos?.version}
    </span>
  );
  const bar = (
    <div
      className={'pos-menubar pos-menubar--' + layout}
      ref={root}
      onKeyDown={handleKeys}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          select(null);
          expand(false);
        }
      }}
    >
      {title && <Monitor className="pos-caption-mark" size={16} aria-hidden />}
      {compact ? (
        <div className="pos-compact-root">
          <button
            type="button"
            ref={launcher}
            className="pos-compact-trigger"
            data-menu-top
            aria-expanded={expanded}
            aria-controls={expanded ? id : undefined}
            onClick={() => expand(!expanded)}
          >
            <Menu size={17} aria-hidden /> Menu <ChevronDown size={13} aria-hidden /> {badge}
          </button>
          {expanded && (
            <div className="pos-menu-panel pos-compact-panel" id={id}>
              <div
                role="menu"
                aria-label="POS menu groups"
                className="pos-compact-groups"
                data-menu-column="groups"
              >
                {groups.map((group) => (
                  <button
                    key={group.label}
                    type="button"
                    role="menuitem"
                    aria-pressed={section === group}
                    data-group-label={group.label}
                    onClick={() => choose(group.label)}
                  >
                    <group.icon size={16} aria-hidden /> <span>{group.label}</span>
                    <ChevronRight className="pos-menu-next" size={13} aria-hidden />
                  </button>
                ))}
              </div>
              <div
                role="menu"
                aria-label={section.label}
                className="pos-compact-items"
                data-menu-column="items"
              >
                {entries(section)}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="pos-menu-strip" role="menubar" aria-label="POS menu">
          {groups.map((group, index) => (
            <div
              className="pos-menu-group"
              key={group.label}
              role="none"
              data-menu-group={group.label}
            >
              <button
                type="button"
                role="menuitem"
                tabIndex={focused === group.label ? 0 : -1}
                id={id + index}
                aria-expanded={active === group.label}
                aria-haspopup="menu"
                data-menu-top
                onFocus={() => setFocused(group.label)}
                onClick={() => {
                  if (active === group.label) select(null);
                  else {
                    select(group.label);
                    focusPanel('.pos-menu-panel [role=menuitem]');
                  }
                }}
              >
                {group.label}
                <ChevronDown size={12} aria-hidden />
                {group.label === 'Help' && badge}
              </button>
              {active === group.label && (
                <div
                  role="menu"
                  aria-labelledby={id + index}
                  className="pos-menu-panel"
                  data-menu-column="items"
                >
                  {entries(group)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {!inline && <div className="pos-menu-spacer" aria-hidden />}
      {!inline && (
        <button
          type="button"
          className="pos-menu-search"
          onClick={search}
          aria-label="Find a page (Ctrl K)"
        >
          <Search size={15} aria-hidden /> <span>Find a page</span> <kbd>Ctrl K</kbd>
        </button>
      )}
      {!inline && version}
    </div>
  );
  return frame ? createPortal(bar, frame) : bar;
}
