import { frontDeskAccount } from '@hotelqr/contracts';
import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { OfflineTill } from './offline-till.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';

import { useNavigate } from '@tanstack/react-router';
import { canSee } from '../lib/portal-policy.js';
import {
  BookOpen,
  Inbox,
  ClipboardCheck,
  ChefHat,
  History,
  Grid2X2,
  ReceiptText,
  ShoppingBasket,
  Table2,
  X,
  Search,
} from 'lucide-react';
import type { StaffIdentity } from '../lib/auth.js';
import type { StaffNavItem } from '../lib/staff-navigation.js';
import { mobileWorkspaces, preferred } from '../lib/mobile.js';
import { deskSetting, pos } from './bridge.js';
import './terminal.css';

const sales = ['/assisted-orders', '/assisted-orders/table-checks', '/assisted-orders/cashier'];
const shortcuts = ['F3', 'F4', 'F6'];
export function TerminalInfo({ hotel }: { hotel: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="pos-identity">
      <span className="pos-hotel-emblem" aria-hidden="true">
        <HotelLogo hotelName={hotel} variant="icon" />
      </span>
      <div>
        <strong className="pos-hotel-wordmark" title={hotel}>
          {hotel === 'Ternopil Dew Hotel & Suite' ? 'Ternopil Dew' : hotel}
        </strong>
        <small>{deskSetting('name')}</small>
      </div>
      <time>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
    </div>
  );
}

export function TerminalDock({
  user,
  propertyId,
  openGuide,
  items,
}: {
  items: StaffNavItem[];
  openGuide: () => void;
  user: StaffIdentity;
  propertyId: string;
}) {
  const navigate = useNavigate();
  const historyPage = () => void navigate({ to: '/my-orders', search: { propertyId } });
  const allowed = !!propertyId && !pos?.practice && canSee(user, '/my-orders', propertyId);
  const tools = mobileWorkspaces(user);
  const home = preferred(user, deskSetting('start'));
  const path = useRouterState({ select: (s) => s.location.pathname });
  const menu = useRef<HTMLDialogElement>(null);
  const [search, filter] = useState('');
  const primary = [...new Set([...sales, home?.to, ...tools.map((t) => t.to)])]
    .filter((route) => route !== '/')
    .flatMap((route) => tools.filter((t) => t.to === route))
    .slice(0, 4);
  useEffect(() => {
    menu.current?.close();
    filter('');
  }, [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || document.querySelector('dialog[open]'))
        return;
      if (e.key === 'F7' && allowed) {
        e.preventDefault();
        historyPage();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        menu.current?.showModal();
        return;
      }
      if (!shortcuts.includes(e.key)) return;
      const link = document.querySelector<HTMLAnchorElement>(
        '.pos-shortcuts [data-key="' + e.key + '"]',
      );
      if (link) {
        e.preventDefault();
        link.click();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [allowed]);
  const assisted = items.some((i) => i.to === '/assisted-orders');
  const extra = [
    {
      tool: 'handover',
      label: 'Service handover',
      allowed: user.roles.some((r) =>
        ['manager', 'property_admin', 'group_admin'].includes(r.role),
      ),
    },
    {
      tool: 'folios',
      label: 'Reception folios',
      allowed: user.roles.some(
        (r) => !r.outletId && ['manager', 'property_admin', 'group_admin'].includes(r.role),
      ),
    },
  ] as const;
  const matchesGuide = 'staff guide help instructions getting started'.includes(
    search.trim().toLowerCase(),
  );
  const visible = items.filter((i) =>
    (i.label + ' ' + i.description).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <nav
        className="pos-shortcuts"
        aria-label={frontDeskAccount(user) ? 'Reception shortcuts' : 'Till shortcuts'}
      >
        {primary.map((item) => {
          if (item.to === '/kds' && (path === '/kds' || home?.to === '/kds'))
            return [
              { stage: 'placed', label: 'New ticket', icon: Inbox },
              { stage: 'accepted', label: 'Accepted', icon: ClipboardCheck },
              { stage: 'preparing', label: 'Preparing', icon: ChefHat },
              { stage: 'ready', label: 'Ready', icon: ClipboardCheck },
              { stage: 'daily', label: 'Daily report', icon: ReceiptText },
            ].map(({ stage, label, icon: Icon }) => (
              <Link
                key={stage}
                to="/kds"
                search={(prev) => ({ outletId: (prev as { outletId?: string }).outletId, stage })}
                activeOptions={{ includeSearch: true }}
              >
                <Icon size={20} aria-hidden />
                {label}
              </Link>
            ));
          const index = sales.indexOf(item.to);
          const Icon = [ShoppingBasket, Table2, ReceiptText][index] ?? item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              data-key={shortcuts[index]}
              title={
                index === 2 ? 'Till · Record a cash, POS or bank transfer payment (F6)' : undefined
              }
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <Icon size={20} aria-hidden />
              {item.title}
              {index >= 0 && <kbd aria-hidden data-label={shortcuts[index]} />}
            </Link>
          );
        })}
        {allowed && (
          <button
            type="button"
            aria-current={path === '/my-orders' ? 'page' : undefined}
            aria-keyshortcuts="F7"
            onClick={() => historyPage()}
          >
            <History size={20} />
            My orders
            <kbd aria-hidden data-label="F7" />
          </button>
        )}
        <button type="button" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>
          <Grid2X2 size={20} />
          More
          <kbd aria-hidden data-label="F10" />
        </button>
      </nav>
      <dialog
        ref={menu}
        className="pos-launcher"
        aria-label="POS workspaces"
        onClose={() => filter('')}
      >
        <header>
          <h2>Workspaces</h2>
          <button type="button" aria-label="Close workspaces" onClick={() => menu.current?.close()}>
            <X />
          </button>
        </header>
        <label>
          <Search size={19} />
          <input
            autoFocus
            type="search"
            value={search}
            placeholder="Find a workspace"
            aria-label="Find a workspace"
            onChange={(e) => filter(e.target.value)}
          />
        </label>
        <div>
          {!frontDeskAccount(user) &&
            'offline till payments shifts reconciliation'.includes(search.trim().toLowerCase()) && (
              <OfflineTill user={user} />
            )}
          {matchesGuide && (
            <button
              className="pos-open-history"
              type="button"
              aria-haspopup="dialog"
              onClick={() => {
                menu.current?.close();
                openGuide();
              }}
            >
              <BookOpen />
              Staff guide
            </button>
          )}
          {visible.map(({ to, propertyId, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              search={propertyId ? { propertyId } : undefined}
              activeOptions={{ exact: true, includeSearch: false }}
              onClick={() => menu.current?.close()}
            >
              <Icon size={24} />
              {label}
            </Link>
          ))}
          {assisted &&
            extra
              .filter(
                (i) => i.allowed && i.label.toLowerCase().includes(search.trim().toLowerCase()),
              )
              .map((i) => (
                <Link
                  key={i.tool}
                  to="/assisted-orders"
                  search={{ tool: i.tool }}
                  onClick={() => menu.current?.close()}
                >
                  <ReceiptText />
                  {i.label}
                </Link>
              ))}
          {!visible.length &&
            !matchesGuide &&
            !extra.some(
              (i) =>
                assisted &&
                i.allowed &&
                i.label.toLowerCase().includes(search.trim().toLowerCase()),
            ) && <p>No matching workspaces.</p>}
        </div>
      </dialog>
    </>
  );
}
