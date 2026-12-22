import { canViewSummary } from './daily-summary.js';
import { OfflineTill } from './offline-till.js';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';

import { useNavigate } from '@tanstack/react-router';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import {
  BookOpen,
  Coffee,
  GitFork,
  History,
  Grid2X2,
  ReceiptText,
  ShoppingBasket,
  Table2,
  X,
  Search,
  Monitor,
} from 'lucide-react';
import type { StaffIdentity } from '../lib/auth.js';
import { staffNavigation } from '../lib/staff-navigation.js';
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
      <span className="pos-mark">
        <Monitor size={18} />
        <span>
          POS
          <span className="pos-version" dir="ltr">
            v{pos!.version}
          </span>
        </span>
      </span>
      <div>
        <strong>{hotel}</strong>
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
}: {
  openGuide: () => void;
  user: StaffIdentity;
  propertyId: string;
}) {
  const availability = useQuery({
    queryKey: ['breakfast-access', user.id, propertyId],
    queryFn: () => api<{ view: boolean }>('/api/v1/staff/breakfast/' + propertyId + '/access'),
    enabled: !!propertyId && !pos?.practice && user.roles.some((r) => r.propertyId === propertyId),
    retry: false,
    staleTime: 60000,
  });
  const canBreakfast = !!availability.data?.view && !availability.error;
  const navigate = useNavigate();
  const historyPage = () => void navigate({ to: '/my-orders', search: { propertyId } });
  const allowed =
    !!propertyId &&
    !pos?.practice &&
    user.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        ((r.role === 'group_admin' && !r.outletId) ||
          ASSISTED_ORDER_ROLES.some((role) => role === r.role)),
    );
  const items = staffNavigation(user);
  const tools = mobileWorkspaces(user);
  const home = preferred(user, deskSetting('start'));
  const path = useRouterState({ select: (s) => s.location.pathname });
  const menu = useRef<HTMLDialogElement>(null);
  const [search, filter] = useState('');
  const primary = [...new Set([...sales, home?.to, ...tools.map((t) => t.to)])]
    .flatMap((route) => tools.filter((t) => t.to === route))
    .slice(0, 5);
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
        (r) =>
          !r.outletId &&
          ['front_desk', 'manager', 'property_admin', 'group_admin'].includes(r.role),
      ),
    },
  ] as const;
  const matchesSplit =
    !!propertyId &&
    !pos?.practice &&
    'split orders preparation tickets kitchen bar'.includes(search.trim().toLowerCase()) &&
    user.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        [
          'group_admin',
          'property_admin',
          'manager',
          'cashier',
          'front_desk',
          'runner',
          'waiter',
          'kitchen',
          'bar',
        ].includes(r.role),
    );
  const matchesBreakfast =
    canBreakfast && 'breakfast register room service morning'.includes(search.trim().toLowerCase());
  const matchesGuide = 'staff guide help instructions getting started'.includes(
    search.trim().toLowerCase(),
  );
  const matchesHistory = allowed && 'my orders order history'.includes(search.trim().toLowerCase());
  const visible = items.filter((i) =>
    (i.label + ' ' + i.description).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <nav className="pos-shortcuts" aria-label="Till shortcuts">
        {primary.map((item) => {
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
          {'offline till payments shifts reconciliation'.includes(search.trim().toLowerCase()) && (
            <OfflineTill user={user} />
          )}
          {canBreakfast && 'breakfast receipts'.includes(search.trim().toLowerCase()) && (
            <Link className="pos-open-history" to="/breakfast-receipts" search={{ propertyId }}>
              <ReceiptText /> Breakfast receipts
            </Link>
          )}
          {matchesBreakfast && (
            <Link className="pos-open-history" to="/breakfast" search={{ propertyId }}>
              <Coffee />
              Breakfast register
            </Link>
          )}
          {canViewSummary() &&
            'summary daily weekly monthly payments'.includes(search.trim().toLowerCase()) && (
              <Link className="pos-open-history" to="/summary" search={{ outletId: undefined }}>
                <ReceiptText />
                Summary
              </Link>
            )}
          {matchesSplit && (
            <Link className="pos-open-history" to="/split-orders" search={{ propertyId }}>
              <GitFork />
              Split orders
            </Link>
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
          {visible.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: true, includeSearch: false }}
              onClick={() => menu.current?.close()}
            >
              <Icon size={24} />
              {label}
            </Link>
          ))}
          {matchesHistory && (
            <button
              className="pos-open-history"
              type="button"
              onClick={() => {
                menu.current?.close();
                historyPage();
              }}
            >
              <History />
              My orders
            </button>
          )}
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
            !matchesBreakfast &&
            !matchesSplit &&
            !matchesHistory &&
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
