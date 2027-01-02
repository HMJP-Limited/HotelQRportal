import { frontDeskAccount, receptionProperty } from '@hotelqr/contracts';
import { staffNavigation, type StaffPage } from './staff-navigation.js';
import type { StaffIdentity } from './auth.js';

type Host = Window & { ReactNativeWebView?: { postMessage: (data: string) => void } };
export function inApp() {
  return (
    typeof window !== 'undefined' &&
    !!(window as Host).ReactNativeWebView &&
    /HotelQRStaff\/\d+/.test(navigator.userAgent)
  );
}
export function native(
  type: 'hello' | 'lock' | 'toggleLock' | 'alerts' | 'scan' | 'print' | 'printers' | 'kiosk',
  pdf?: string,
) {
  if (inApp()) (window as Host).ReactNativeWebView!.postMessage(JSON.stringify({ type, pdf }));
}
export function mobileWorkspaces(user: StaffIdentity) {
  const shortcuts: Partial<Record<StaffPage, string>> = {
    '/': 'Home',
    '/reception': 'Reception',
    '/reception-folios': 'Folios',
    '/security': 'Account',
    '/assisted-orders': 'Order',
    '/assisted-orders/table-checks': 'Tables',
    '/assisted-orders/cashier': 'Till',
    '/kds': 'Kitchen',
    '/runner': 'Delivery',
    '/all-orders': 'All orders',
    '/manager': 'Manager',
    '/finance': 'Finance',
    '/greetings': 'Greetings',
    '/reports': 'Reports',
  };
  return staffNavigation(user).flatMap((item) => {
    const title =
      item.to === '/security' && !frontDeskAccount(user) ? undefined : shortcuts[item.to];
    return title
      ? [
          {
            ...item,
            title:
              item.to === '/kds' &&
              user.roles.some((r) => r.role === 'bar') &&
              !user.roles.some((r) => r.role === 'kitchen')
                ? 'Bar'
                : title,
          },
        ]
      : [];
  });
}
export function preferred(user: StaffIdentity, saved?: string | null) {
  const available = mobileWorkspaces(user);
  if (frontDeskAccount(user)) return available.find((i) => i.to === '/reception') ?? available[0]!;
  const preset = available.find((x) => x.to === saved);
  if (preset) return preset;
  const priority: Record<string, string> = {
    group_admin: '/',
    property_admin: '/',
    manager: '/manager',
    cashier: '/assisted-orders/cashier',
    accountant: '/finance',
    stock_keeper: '/stores',
    waiter: '/assisted-orders',
    front_desk: '/reception',
    kitchen: '/kds',
    bar: '/kds',
    runner: '/runner',
  };
  for (const [role, path] of Object.entries(priority)) {
    if (!user.roles.some((r) => r.role === role)) continue;
    const match = available.find((item) => item.to === path);
    if (match) return match;
  }
  return available[0]!;
}
// The launch preference changes where a shift starts, never the positions of familiar tabs.
export function mobileTabs(user: StaffIdentity) {
  const available = mobileWorkspaces(user);
  if (frontDeskAccount(user))
    return available.sort((a, b) => Number(b.to === '/reception') - Number(a.to === '/reception'));
  const primary = preferred(user);
  const first = [primary.to, '/assisted-orders', '/assisted-orders/cashier'];
  const shortcuts = new Set(['/', ...first.filter((path) => available.some((w) => w.to === path))]);
  for (const workspace of available) {
    if (shortcuts.size === 4) break;
    shortcuts.add(workspace.to);
  }
  return available.filter((w) => shortcuts.has(w.to));
}

export const draftKeyFor = (id: string) => 'hotelqr.mobile.draft.' + id;
export const draftLifetime = 8 * 3600000;
export const draftChanged = 'hotelqr:draft-changed';
export function draftQuantity(id: string): number {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKeyFor(id)) ?? 'null');
    if (!saved || !(Date.now() - saved.at < draftLifetime)) return 0;
    return saved.lines.reduce(
      (total: number, line: { quantity: number }) =>
        total + (Number.isInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0),
      0,
    );
  } catch {
    return 0;
  }
}
export const stationKey = (id: string) => 'hotelqr.mobile.station.' + id;
export function mobileStart(user: StaffIdentity | null) {
  if (user && frontDeskAccount(user)) return receptionProperty(user) ? '/reception' : '/security';
  if (user?.roles.some((r) => r.role === 'director')) return '/';
  if (
    user?.roles.length &&
    user.roles.every((r) => ['stock_keeper', 'accountant', 'manager'].includes(r.role))
  )
    return '/' as const;
  if (user && window.hotelPOS) return preferred(user, window.hotelPOS.read('settings.start')).to;
  if (!user || !inApp()) return '/';
  return preferred(user, localStorage.getItem(stationKey(user.id))).to;
}
export async function printPDF(blob: Blob) {
  if (blob.size > 5_900_000) throw new Error('Document too large for mobile printing.');
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the print document.'));
    reader.readAsDataURL(blob.slice(0, blob.size, 'application/pdf'));
  });
  if (!url.startsWith('data:application/pdf;base64,JVBERi0')) throw new Error('Invalid PDF.');
  native('print', url);
}

export async function loginStart(user: StaffIdentity | null) {
  const preferred = mobileStart(user);
  if (user && frontDeskAccount(user)) return preferred;
  if (
    !user ||
    !window.hotelPOS ||
    window.hotelPOS.practice ||
    preferred === '/' ||
    user.roles.some((r) =>
      [
        'director',
        'group_admin',
        'property_admin',
        'accountant',
        'manager',
        'stock_keeper',
      ].includes(r.role),
    )
  )
    return preferred;
  const { api } = await import('./api.js');
  const properties = await api<{ inventory?: boolean; storeDuty?: boolean }[]>(
    '/api/v1/staff/sku/properties',
    { signal: AbortSignal.timeout(3500) },
  ).catch(() => []);
  return properties.some((h) => h.inventory && h.storeDuty) ? '/stores' : preferred;
}
