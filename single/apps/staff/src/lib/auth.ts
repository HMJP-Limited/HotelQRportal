import { staffAssignment, frontDeskAccount } from '@hotelqr/contracts';
import { assistance, endAssistance } from './assistance.js';
import { clearReportLink } from '@hotelqr/report-ui/report-link';
type Additional = {
  grants: import('@hotelqr/contracts').StaffGrant[];
  properties: {
    id: string;
    name: string;
    baseCurrency: string;
    timeZone: string;
    locale: string;
    allergenStandard: import('@hotelqr/contracts').AllergenStandard;
    allergensEnabled: boolean;
    allergenTags: import('@hotelqr/contracts').AllergenTag[];
  }[];
};
let extra: (Additional & { id: string }) | undefined;
export function setPageTasks(id: string, data?: Additional) {
  extra =
    data && Array.isArray(data.grants)
      ? { id, grants: data.grants, properties: data.properties ?? [] }
      : undefined;
}
export interface StaffIdentity {
  supervisor?: boolean;
  isTestAccount?: boolean;
  grants?: Additional['grants'];
  grantProperties?: Additional['properties'];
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
    const user = JSON.parse(value) as StaffIdentity;
    return {
      ...user,
      // Stale till assignments must not subscribe Reception to order feeds.
      roles: (frontDeskAccount(user)
        ? user.roles.filter((r) => r.role === 'front_desk')
        : user.roles
      ).map(staffAssignment),
      grants: extra?.id === user.id ? extra.grants : undefined,
      grantProperties: extra?.id === user.id ? extra.properties : undefined,
    };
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
    currentUser()?.roles.some((assignment) =>
      assignment.role === 'group_admin' ? !assignment.outletId : roles.includes(assignment.role),
    ),
  );
}

export function clearSession() {
  extra = undefined;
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
