'use client';

import { useOrderChime } from '@hotelqr/auth-ui/order-chime';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { guestClient } from '../lib/guest-client';
import { guestText } from '../lib/journey-copy';

type Tracked = { id: string; status: string; revision: number };
type Controls = {
  enabledFor: string | null;
  failed: boolean;
  prepare: () => void;
  confirm: (order: Tracked) => void;
  toggle: (order: Tracked) => void;
  observe: (order: Tracked) => void;
};
const OrderSounds = createContext<Controls | null>(null);
export function useGuestOrderSounds() {
  const value = useContext(OrderSounds);
  if (!value) throw new Error('Missing order sound provider');
  return value;
}

export function GuestOrderSounds({
  language,
  children,
}: {
  language: string;
  children: ReactNode;
}) {
  const { enabled, failed, toggle, play, start } = useOrderChime();
  const tracked = useRef<Tracked | null>(null);
  const [following, setFollowing] = useState<string | null>(null);
  const [notice, setNotice] = useState<Tracked | null>(null);
  const pathname = usePathname();
  const onTracker = pathname === '/orders/' + following;
  const t = guestText(language);
  const observe = useCallback(
    (next: Tracked, showNotice = false) => {
      const last = tracked.current;
      if (!last || next.id !== last.id || next.revision <= last.revision) return;
      tracked.current = next;
      if (next.status !== last.status) {
        play();
        if (showNotice) setNotice(next);
      }
    },
    [play],
  );
  useEffect(() => {
    if (!enabled || !following || onTracker) return;
    let active = true;
    let busy = false;
    async function refresh() {
      if (
        tracked.current &&
        ['cancelled', 'voided', 'completed', 'completed_with_comp'].includes(tracked.current.status)
      )
        return;
      if (busy || document.hidden || !navigator.onLine) return;
      busy = true;
      try {
        const { order, status } = await guestClient<{
          order: { id: string; revision: number };
          status: string;
        }>('orders/' + encodeURIComponent(following!));
        if (active) observe({ ...order, status }, true);
      } catch {
        // A later poll can recover from a temporary loss of connectivity.
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, following, onTracker, observe]);
  return (
    <OrderSounds.Provider
      value={{
        enabledFor: enabled ? following : null,
        failed,
        observe,
        // Unlock audio during the submit gesture. Only a confirmed response
        // changes the order being followed or makes a sound.
        prepare() {
          void start();
        },
        confirm(order) {
          if (tracked.current?.id === order.id) return;
          setNotice(null);
          tracked.current = order;
          setFollowing(order.id);
          play();
        },
        toggle(order) {
          setNotice(null);
          if (enabled && following === order.id) {
            setFollowing(null);
            tracked.current = null;
            void toggle();
          } else {
            tracked.current = order;
            setFollowing(order.id);
            if (!enabled) void toggle();
          }
        },
      }}
    >
      {enabled && notice && !onTracker && (
        <aside className="guest-order-update" role="status">
          <Link href={'/orders/' + encodeURIComponent(notice.id)}>
            {t('Order status updated')} ·{' '}
            {t(
              notice.status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
            )}
          </Link>
          <button type="button" aria-label={t('Dismiss')} onClick={() => setNotice(null)}>
            ×
          </button>
        </aside>
      )}
      {children}
    </OrderSounds.Provider>
  );
}
