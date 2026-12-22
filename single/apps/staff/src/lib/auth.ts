import { assistance, endAssistance } from './assistance.js';
import { clearReportLink } from '@hotelqr/report-ui/report-link';
export interface StaffIdentity {
  id: string;
  email: string;
  name: string;
  roles: Array<{ role: string; propertyId: string; outletId?: string | null }>;
}

const accessKey = 'hotelqr.staff.access';
const userKey = 'hotelqr.staff.user';
const sessionHintKey = 'hotelqr.staff.session';

const identityStore = () => (window.hotelPOS ? sessionStorage : localStorage);

export function saveSession(session: { accessToken: string; user: StaffIdentity }) {
  sessionStorage.setItem(accessKey, session.accessToken);
  identityStore().setItem(userKey, JSON.stringify(session.user));
  identityStore().setItem(sessionHintKey, '1');
  // Remove refresh credentials stored by pre-cookie application releases.
  localStorage.removeItem('hotelqr.staff.refresh');
}

export function updateAccessToken(accessToken: string) {
  sessionStorage.setItem(accessKey, accessToken);
}

export function accessToken() {
  if (assistance) return assistance.token;
  return typeof window === 'undefined' ? null : sessionStorage.getItem(accessKey);
}

export function hasSessionHint() {
  if (assistance) return false;
  return typeof window !== 'undefined' && identityStore().getItem(sessionHintKey) === '1';
}

export function currentUser(): StaffIdentity | null {
  if (assistance) return assistance.user;
  if (typeof window === 'undefined') return null;
  const value = identityStore().getItem(userKey);
  if (!value) return null;
  try {
    return JSON.parse(value) as StaffIdentity;
  } catch {
    clearSession();
    return null;
  }
}

export function isAuthenticated() {
  return Boolean((accessToken() || hasSessionHint()) && currentUser());
}

export function hasAnyRole(roles: string[]) {
  return Boolean(
    currentUser()?.roles.some(
      (assignment) => assignment.role === 'group_admin' || roles.includes(assignment.role),
    ),
  );
}

export function clearSession() {
  if (assistance) return endAssistance();
  if (typeof window === 'undefined') return;
  // Unsent table orders belong to the current sign-in only.
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const key = sessionStorage.key(i);
    if (
      key &&
      [
        'hotelqr.mobile.draft.',
        'hotelqr.held.',
        'hotelqr.pdf.',
        'hotelqr.delivery.',
        'hotelqr.favourites.',
      ].some((prefix) => key.startsWith(prefix))
    )
      sessionStorage.removeItem(key);
  }
  sessionStorage.removeItem(accessKey);
  identityStore().removeItem(userKey);
  identityStore().removeItem(sessionHintKey);
  localStorage.removeItem('hotelqr.staff.refresh');
}

export async function revokeSession() {
  if (assistance) return endAssistance();
  clearReportLink('staff');
  clearSession();
  await fetch('/api/v1/auth/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    keepalive: true,
    signal: AbortSignal.timeout(6000),
    credentials: 'same-origin',
  }).catch(() => undefined);
}
