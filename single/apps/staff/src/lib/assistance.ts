import type { StaffIdentity } from './auth.js';

type Assistance = { admin: string; user: StaffIdentity; token: string; expires: string };
export let assistance: Assistance | undefined;
let closed = false;
export function endAssistance() {
  if (!assistance || closed) return;
  closed = true;
  void fetch('/api/v1/auth/assistance/end', {
    method: 'POST',
    credentials: 'omit',
    keepalive: true,
    headers: { authorization: 'Bearer ' + assistance.token },
  }).catch(() => {});
  window.location.replace('about:blank');
}

export async function openAssistance() {
  if (!location.hash.startsWith('#assist=') || window.hotelPOS) return true;
  const code = location.hash.slice(8);
  history.replaceState({}, '', '/');
  try {
    const resp = await fetch('/api/v1/auth/assistance/claim', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!resp.ok) throw new Error();
    const session: Assistance = await resp.json();
    const remaining = Date.parse(session.expires) - Date.now();
    if (!session.token.startsWith('assist_') || !(remaining > 0)) throw new Error();
    assistance = session;
    // Keep this temporary session in memory, separate from any personal sign-in on this device.
    const banner = document.createElement('aside');
    banner.className = 'assist-banner';
    banner.textContent =
      'Read-only assistance · ' +
      session.admin +
      ' viewing ' +
      session.user.name +
      ' · Ends ' +
      new Date(session.expires).toLocaleTimeString();
    const end = document.createElement('button');
    end.textContent = 'End assistance';
    end.onclick = endAssistance;
    banner.append(end);
    document.body.prepend(banner);
    const resize = () =>
      document.documentElement.style.setProperty('--assist-height', banner.offsetHeight + 'px');
    resize();
    new ResizeObserver(resize).observe(banner);
    setTimeout(endAssistance, Math.min(remaining, 600000));
    window.addEventListener('pagehide', () => {
      if (!closed)
        void fetch('/api/v1/auth/assistance/end', {
          method: 'POST',
          credentials: 'omit',
          keepalive: true,
          headers: { authorization: 'Bearer ' + session.token },
        }).catch(() => {});
    });
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) endAssistance();
    });
    return true;
  } catch {
    document.body.textContent =
      'This support link has expired or was already used. Start a new session from QR Admin.';
    return false;
  }
}
