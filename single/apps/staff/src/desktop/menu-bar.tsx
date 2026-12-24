import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { sidebarGroup, type StaffNavItem } from '../lib/staff-navigation.js';
import { pos } from './bridge.js';
import './menu-bar.css';

type Command = { label: string; run: () => void };
type Entry = StaffNavItem | Command;
type Group = { label: string; entries: Entry[] };
const openButton = (label: string) =>
  document
    .querySelector<HTMLButtonElement>('.staff-topbar button[aria-label="' + label + '"]')
    ?.click();

export function DesktopMenuBar({
  items,
  guide,
  search,
  refresh,
  support,
  attention,
  executive,
}: {
  items: StaffNavItem[];
  guide: () => void;
  search: () => void;
  refresh: () => void;
  support: boolean;
  attention: number;
  executive: boolean;
}) {
  const ops = ['Operations', 'Breakfast'];
  const finance = ['Finance & reports'];
  const groups: Group[] = [
    {
      label: 'File',
      entries: [
        ...items.filter((item) => item.to === '/security'),
        ...(pos?.practice
          ? []
          : [{ label: 'My PIN & profile', run: () => openButton('My PIN & profile') }]),
        { label: 'Lock terminal', run: () => openButton('Lock terminal') },
      ],
    },
    {
      label: 'Orders',
      entries: [
        ...items.filter(
          (item) =>
            sidebarGroup(item) === 'Orders & payments' && item.to !== '/assisted-orders/cashier',
        ),
        ...(executive
          ? [{ label: 'Executive orders', run: () => openButton('Executive orders') }]
          : []),
      ],
    },
    {
      label: 'Operations',
      entries: items.filter((item) => ops.includes(sidebarGroup(item)) && item.to !== '/security'),
    },
    {
      label: 'Finance',
      entries: items.filter(
        (item) => finance.includes(sidebarGroup(item)) || item.to === '/assisted-orders/cashier',
      ),
    },
    {
      label: 'Management',
      entries: items.filter(
        (item) =>
          ![...ops, ...finance, 'Orders & payments'].includes(sidebarGroup(item)) &&
          item.to !== '/security',
      ),
    },
    {
      label: 'View',
      entries: [
        { label: 'Find a page', run: search },
        { label: 'Refresh workspace', run: refresh },
        {
          label: 'Toggle full screen',
          run: () => {
            void pos?.fullscreen();
          },
        },
        {
          label: 'Switch light / dark mode',
          run: () => {
            document
              .querySelector<HTMLButtonElement>('.staff-topbar button[aria-label$=" mode"]')
              ?.click();
          },
        },
        { label: 'POS terminal', run: () => openButton('POS terminal') },
      ],
    },
    {
      label: 'Help',
      entries: [
        { label: 'Staff guide', run: guide },
        ...(support ? [{ label: 'Staff support', run: () => openButton('Staff support') }] : []),
      ],
    },
  ].filter((group) => group.entries.length);
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const [active, select] = useState<number | null>(null);
  const [focus, focusAt] = useState(0);
  const focusMenu = (index: number, final = false) => {
    select(index);
    requestAnimationFrame(() => {
      const entries = container.current?.querySelectorAll<HTMLElement>(
        '[role=menu] [role=menuitem]',
      );
      if (entries?.length) entries[final ? entries.length - 1 : 0]?.focus();
    });
  };
  const focusBar = (index: number) => {
    focusAt(index);
    container.current?.querySelectorAll<HTMLButtonElement>('button[aria-haspopup]')[index]?.focus();
  };
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (!event.altKey || event.key !== 'F10' || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      container.current?.querySelector<HTMLButtonElement>('button')?.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const inMenu = !!target.closest('[role=menu]');
    const index = Number(target.closest<HTMLElement>('[data-menu-index]')?.dataset.menuIndex);
    if (!Number.isInteger(index)) return;
    if (event.key === 'Tab') {
      select(null);
      return;
    }
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (delta) {
      event.preventDefault();
      const next = (index + delta + groups.length) % groups.length;
      focusBar(next);
      if (active !== null) select(next);
    } else if (event.key === 'Escape' && active !== null) {
      event.preventDefault();
      focusBar(index);
      select(null);
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (inMenu) {
        const entries = Array.from(
          target.closest('[role=menu]')!.querySelectorAll<HTMLElement>('[role=menuitem]'),
        );
        const at = entries.indexOf(target);
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? entries.length - 1
              : (at + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
        entries[next]?.focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        const next = event.key === 'Home' ? 0 : groups.length - 1;
        focusBar(next);
        select(null);
      } else focusMenu(index, event.key === 'ArrowUp');
    }
  }
  return (
    <div
      className="pos-menubar"
      role="menubar"
      aria-label="POS menu"
      ref={container}
      onKeyDown={move}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) select(null);
      }}
    >
      {groups.map(({ label, entries }, index) => (
        <div className="pos-menu-group" key={label} role="none" data-menu-index={index}>
          <button
            type="button"
            role="menuitem"
            tabIndex={focus === index ? 0 : -1}
            id={id + index}
            aria-expanded={active === index}
            aria-haspopup="menu"
            onFocus={() => focusAt(index)}
            onClick={() => (active === index ? select(null) : focusMenu(index))}
          >
            {label}
            {label === 'Help' && support && attention > 0 && (
              <span className="pos-menu-attention" aria-label={attention + ' items need attention'}>
                {attention}
              </span>
            )}
          </button>
          {active === index && (
            <div role="menu" aria-labelledby={id + index} className="pos-menu-panel">
              {entries.map((item) =>
                'to' in item ? (
                  <Link
                    key={item.to}
                    role="menuitem"
                    tabIndex={-1}
                    to={item.to}
                    search={item.propertyId ? { propertyId: item.propertyId } : undefined}
                    activeOptions={{ exact: true, includeSearch: false }}
                    onClick={() => {
                      focusBar(index);
                      select(null);
                    }}
                  >
                    <item.icon size={16} aria-hidden />
                    {item.label}
                  </Link>
                ) : (
                  <button
                    key={item.label}
                    role="menuitem"
                    tabIndex={-1}
                    type="button"
                    onClick={() => {
                      focusBar(index);
                      select(null);
                      item.run();
                    }}
                  >
                    {item.label}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
