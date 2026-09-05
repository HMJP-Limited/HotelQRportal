export interface StaffIdentity {
  id: string;
  email: string;
  name: string;
  roles: Array<{ role: string; propertyId: string; outletId?: string | null }>;
}

const accessKey = 'hotelqr.staff.access';
const refreshKey = 'hotelqr.staff.refresh';
const userKey = 'hotelqr.staff.user';

export function saveSession(session: {
  accessToken: string;
  refreshToken: string;
  user: StaffIdentity;
}) {
  localStorage.setItem(accessKey, session.accessToken);
  localStorage.setItem(refreshKey, session.refreshToken);
  localStorage.setItem(userKey, JSON.stringify(session.user));
}

export function updateAccessToken(accessToken: string) {
  localStorage.setItem(accessKey, accessToken);
}

export function updateTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem(accessKey, accessToken);
  localStorage.setItem(refreshKey, refreshToken);
}

export function accessToken() {
  return typeof window === 'undefined' ? null : localStorage.getItem(accessKey);
}

export function refreshToken() {
  return typeof window === 'undefined' ? null : localStorage.getItem(refreshKey);
}

export function currentUser(): StaffIdentity | null {
  if (typeof window === 'undefined') return null;
  const value = localStorage.getItem(userKey);
  if (!value) return null;
  try {
    return JSON.parse(value) as StaffIdentity;
  } catch {
    clearSession();
    return null;
  }
}

export function isAuthenticated() {
  return Boolean(accessToken() && refreshToken() && currentUser());
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(accessKey);
  localStorage.removeItem(refreshKey);
  localStorage.removeItem(userKey);
}

export async function revokeSession() {
  const token = refreshToken();
  clearSession();
  if (!token) return;
  await fetch('/api/v1/auth/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: token }),
    keepalive: true,
  }).catch(() => undefined);
}
