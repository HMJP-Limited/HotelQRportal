import { clearReportLink } from '@hotelqr/report-ui/report-link';
export interface HotelSuperAdminIdentity {
  id: string;
  email: string;
  name: string;
  roles: Array<{ role: string; propertyId: string; outletId?: string | null }>;
}

const accessKey = 'hotelqr.owner.access';
const userKey = 'hotelqr.owner.user';
const sessionHintKey = 'hotelqr.owner.session';

export function isHotelSuperAdmin(identity: HotelSuperAdminIdentity) {
  return identity.roles.some(
    (assignment) => assignment.role === 'group_admin' && !assignment.outletId,
  );
}

export function saveOwnerSession(session: { accessToken: string; user: HotelSuperAdminIdentity }) {
  sessionStorage.setItem(accessKey, session.accessToken);
  localStorage.setItem(userKey, JSON.stringify(session.user));
  localStorage.setItem(sessionHintKey, '1');
  sessionStorage.removeItem('hotelqr.platform.access');
  sessionStorage.removeItem('hotelqr.platform.refresh');
  sessionStorage.removeItem('hotelqr.platform.user');
}

export function updateOwnerAccessToken(accessToken: string) {
  sessionStorage.setItem(accessKey, accessToken);
}

export function ownerAccessToken() {
  return typeof window === 'undefined' ? null : sessionStorage.getItem(accessKey);
}

export function hasOwnerSessionHint() {
  return typeof window !== 'undefined' && localStorage.getItem(sessionHintKey) === '1';
}

export function ownerIdentity(): HotelSuperAdminIdentity | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = localStorage.getItem(userKey);
    const identity = value ? (JSON.parse(value) as HotelSuperAdminIdentity) : null;
    if (!identity || !isHotelSuperAdmin(identity)) return null;
    return identity;
  } catch {
    clearOwnerSession();
    return null;
  }
}

export function clearOwnerSession() {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(accessKey);
  localStorage.removeItem(userKey);
  localStorage.removeItem(sessionHintKey);
}

export async function revokeOwnerSession() {
  clearReportLink('owner');
  clearOwnerSession();
  await fetch('/api/v1/auth/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    credentials: 'same-origin',
    keepalive: true,
  }).catch(() => undefined);
}
