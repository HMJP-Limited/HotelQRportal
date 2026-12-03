import { useEffect, useState } from 'react';
type Clock = { familyId: string; idleUntil: number; expiresAt: number };
type Props = {
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  token: () => string | null;
  clear: () => void;
};
function readClaim(token: string | null): Clock | null {
  try {
    const c = JSON.parse(atob(token!.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
    return c.fid && Number.isFinite(c.idleUntil) && Number.isFinite(c.sessionUntil)
      ? { familyId: c.fid, idleUntil: c.idleUntil, expiresAt: c.sessionUntil }
      : null;
  } catch {
    return null;
  }
}
export function SessionClock({ request, token, clear }: Props) {
  const [warning, setWarning] = useState('');
  useEffect(() => {
    let active = true,
      clock = readClaim(token()),
      busy = false,
      lastTouch = 0;
    let checkingInitialClock = true;
    const initialCheckEnds = Date.now() + 3000;
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel('hotelqr.session.clock');
    const accept = (next: Clock) => {
      if (
        !active ||
        !next?.familyId ||
        !Number.isFinite(next.idleUntil) ||
        !Number.isFinite(next.expiresAt)
      )
        return;
      if (clock && (next.familyId !== clock.familyId || next.idleUntil < clock.idleUntil)) return;
      clock = next;
    };
    if (channel)
      channel.onmessage = (e) => {
        if (clock && e.data?.familyId === clock.familyId) accept(e.data);
      };
    const tick = () => {
      if (!active || !clock) return;
      const deadline = Math.min(clock.idleUntil, clock.expiresAt),
        remaining = deadline - Date.now();
      if (remaining <= 0) {
        if (checkingInitialClock && Date.now() < initialCheckEnds) return;
        active = false;
        // Unsaved-form prompts must never keep an expired workstation open.
        window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), {
          capture: true,
          once: true,
        });
        document.body.style.visibility = 'hidden';
        clear();
        window.location.replace('/login');
        return;
      }
      setWarning(
        remaining > 60000
          ? ''
          : clock.expiresAt <= clock.idleUntil
            ? 'Your sign-in expires within one minute. Sign in again to continue.'
            : 'Your workstation will lock within one minute. Interact with the page to stay signed in.',
      );
    };
    const read = () =>
      request<Clock>('/api/v1/auth/session/clock')
        .then((next) => {
          checkingInitialClock = false;
          accept(next);
          tick();
        })
        .catch(() => {
          checkingInitialClock = false;
          tick();
        });
    void read();
    const touch = (event: Event) => {
      if (
        !active ||
        !event.isTrusted ||
        document.visibilityState !== 'visible' ||
        !clock ||
        busy ||
        Date.now() - lastTouch < 5000
      )
        return;
      tick();
      if (!active) return;
      busy = true;
      lastTouch = Date.now();
      void request<Clock>('/api/v1/auth/session/activity', { method: 'POST', body: '{}' })
        .then((next) => {
          if (active) {
            accept(next);
            channel?.postMessage(next);
            tick();
          }
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
    for (const name of events) window.addEventListener(name, touch, { passive: true });
    const restore = () => {
      if (document.visibilityState === 'visible') void read();
    };
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', restore);
    const timer = window.setInterval(tick, 1000);
    return () => {
      active = false;
      clearInterval(timer);
      channel?.close();
      for (const name of events) window.removeEventListener(name, touch);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', restore);
    };
  }, [request, token, clear]);
  return warning ? (
    <aside
      role="alert"
      style={{
        position: 'fixed',
        bottom: 16,
        insetInlineEnd: 16,
        zIndex: 10000,
        maxWidth: 'min(24rem,90vw)',
        background: 'Canvas',
        color: 'CanvasText',
        padding: '1rem',
        border: '2px solid currentColor',
        borderRadius: 8,
      }}
    >
      {warning}
    </aside>
  ) : null;
}
