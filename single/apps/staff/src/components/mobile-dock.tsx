import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Printer,
  Tablet,
  BellRing,
  Check,
  ChevronRight,
  Fingerprint,
  LockKeyhole,
  LayoutGrid,
  Settings2,
  House,
  UtensilsCrossed,
  Truck,
  ChefHat,
  Wine,
  WalletCards,
  Armchair,
  X,
} from 'lucide-react';
import type { StaffIdentity } from '../lib/auth.js';
import { api } from '../lib/api.js';
import {
  native,
  mobileWorkspaces,
  preferred,
  stationKey,
  mobileTabs,
  draftQuantity,
  draftChanged,
} from '../lib/mobile.js';

const dockIcons: Record<string, typeof House> = {
  '/': House,
  '/assisted-orders': UtensilsCrossed,
  '/assisted-orders/table-checks': Armchair,
  '/assisted-orders/cashier': WalletCards,
  '/runner': Truck,
  '/kds': ChefHat,
};

function watchDraft(update: () => void) {
  window.addEventListener(draftChanged, update);
  return () => window.removeEventListener(draftChanged, update);
}

type Info = { platform: 'ios' | 'android'; version: string; lock: boolean };
export function MobileDock({
  user,
  path,
  openAlerts,
  openMenu,
}: {
  user: StaffIdentity;
  path: string;
  openAlerts: () => void;
  openMenu: () => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const sheet = useRef<HTMLDialogElement>(null);
  const [device, setDevice] = useState<Info>();
  const [notifications, setNotifications] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(() => localStorage.getItem(stationKey(user.id)));
  const workspaces = mobileWorkspaces(user);
  const station = preferred(user, saved);
  const tabs = mobileTabs(user);
  const count = useSyncExternalStore(watchDraft, () => draftQuantity(user.id));
  const otherPage = !tabs.some((tab) => tab.to === path);
  const [switching, setSwitching] = useState(false);
  const notify = useRef(openAlerts);
  notify.current = openAlerts;
  useEffect(() => {
    let info: Info | undefined;
    let active = true;
    async function register(pushToken?: string | null) {
      if (!info) return;
      try {
        const result = await api<{ notifications: boolean }>('/api/v1/staff/mobile/session', {
          method: 'POST',
          body: JSON.stringify({ platform: info.platform, version: info.version, pushToken }),
        });
        if (active) {
          setNotifications(result.notifications);
          setError('');
        }
      } catch {
        if (active) setError('Could not sync this device. Check the connection and try again.');
      }
    }
    function receive(e: Event) {
      const message = (e as CustomEvent).detail;
      switch (message?.type) {
        case 'device':
          info = message;
          setDevice(info);
          void register();
          break;
        case 'push':
          void register(message.token);
          break;
        case 'openAlerts':
          sheet.current?.close();
          notify.current();
          break;
        case 'resume':
          void client.invalidateQueries();
          break;
      }
    }
    window.addEventListener('hotelqr:native', receive);
    native('hello');
    const sync = setInterval(() => void register(), 120000);
    return () => {
      active = false;
      clearInterval(sync);
      window.removeEventListener('hotelqr:native', receive);
    };
  }, [user.id, client]);
  return (
    <>
      <div className="mobile-dock-bar">
        <nav className="mobile-dock" aria-label="Quick access">
          {tabs.map(({ to, title, icon }) => {
            const Icon = title === 'Bar' ? Wine : (dockIcons[to] ?? icon);
            const showCount = to === '/assisted-orders' && count > 0;
            return (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: true, includeSearch: false }}
                activeProps={{ 'aria-current': 'page' }}
                aria-description={
                  showCount
                    ? count + (count === 1 ? ' item in draft' : ' items in draft')
                    : undefined
                }
              >
                <span className="mobile-dock-icon">
                  <Icon aria-hidden size={22} />
                  {showCount && <b aria-hidden>{count > 99 ? '99+' : count}</b>}
                </span>
                {title}
              </Link>
            );
          })}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-controls="mobile-workspaces"
            aria-expanded={switching}
            aria-current={otherPage ? 'location' : undefined}
            onClick={() => {
              sheet.current?.showModal();
              setSwitching(true);
            }}
          >
            <span className="mobile-dock-icon">
              <LayoutGrid size={22} aria-hidden />
            </span>
            Switch
          </button>
        </nav>
      </div>
      <dialog
        ref={sheet}
        id="mobile-workspaces"
        onClose={() => setSwitching(false)}
        className="mobile-switch"
        aria-label="Workspaces"
      >
        <header>
          <div>
            <small>HotelQR Staff</small>
            <h2>Workspaces</h2>
          </div>
          <button aria-label="Close workspaces" onClick={() => sheet.current?.close()}>
            <X />
          </button>
        </header>
        <div className="mobile-options">
          {workspaces.map(({ icon: Icon, label, to, title }) => (
            <button
              key={to}
              aria-pressed={path === to}
              onClick={() => {
                sheet.current?.close();
                void navigate({ to });
              }}
            >
              <span className="mobile-work-icon">
                <Icon size={22} aria-hidden />
              </span>
              {title === 'Bar' ? 'Bar tickets' : label}
              {path === to && <Check size={17} aria-hidden />}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            sheet.current?.close();
            openMenu();
          }}
        >
          <Settings2 size={20} aria-hidden /> All pages and account settings{' '}
          <ChevronRight size={18} />
        </button>
        <div className="mobile-device">
          <label>
            Open after sign-in
            <select
              value={station.to}
              onChange={(e) => {
                localStorage.setItem(stationKey(user.id), e.target.value);
                setSaved(e.target.value);
              }}
            >
              {workspaces.map((w) => (
                <option key={w.to} value={w.to}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>

          {device && (
            <>
              <button
                className="mobile-toggle"
                aria-pressed={notifications}
                onClick={() =>
                  notifications
                    ? window.dispatchEvent(
                        new CustomEvent('hotelqr:native', {
                          detail: { type: 'push', token: null },
                        }),
                      )
                    : native('alerts')
                }
              >
                <BellRing size={19} />
                Order alerts <strong>{notifications ? 'On' : 'Off'}</strong>
              </button>
              <button
                className="mobile-toggle"
                aria-pressed={device.lock}
                onClick={() => native('toggleLock')}
              >
                <Fingerprint size={19} />
                Device lock <strong>{device.lock ? 'On' : 'Off'}</strong>
              </button>

              <button onClick={() => native('printers')}>
                <Printer size={19} /> Printer settings
              </button>
              <button onClick={() => native('kiosk')}>
                <Tablet size={19} />{' '}
                {device.platform === 'ios' ? 'Guided Access' : 'Pin or unpin this app'}
              </button>
              {device.lock && (
                <button
                  onClick={() => {
                    sheet.current?.close();
                    native('lock');
                  }}
                >
                  <LockKeyhole size={19} />
                  Lock now
                </button>
              )}
            </>
          )}
        </div>
        <small>
          Settings apply to this device. Use device lock only on a personal phone. Sign out before
          handing it to someone else.
        </small>
        {error && (
          <button role="alert" onClick={() => native('hello')}>
            {error}
          </button>
        )}
      </dialog>
    </>
  );
}
