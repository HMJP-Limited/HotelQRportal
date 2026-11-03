import type { StaffPage } from './staff-navigation.js';
export interface StaffAlert {
  id: string;
  title: string;
  detail: string;
  priority: 'urgent' | 'ready' | 'notice';
  to: StaffPage;
  ageSeconds: number;
}
export interface AlertOutlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
  isAcceptingOrders: boolean;
  pausedReason: string | null;
}
export interface AlertOrder {
  id: string;
  number: string;
  status: string;
  ageSeconds?: number;
  sla?: string;
  placedAt?: string;
  readyAt?: string | null;
}
export const staffOutletName = (outlet: Pick<AlertOutlet, 'nameI18n'>) =>
  outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0] ?? 'Outlet';
export function orderAlert(
  order: AlertOrder,
  outlet: string,
  to: StaffPage,
  now = Date.now(),
): StaffAlert | undefined {
  if (['delivered', 'completed', 'cancelled', 'rejected', 'voided'].includes(order.status)) return;
  const age =
    order.ageSeconds ??
    (order.placedAt ? Math.max(0, (now - Date.parse(order.placedAt)) / 1000) : 0);
  const safeAge = Number.isFinite(age) ? Math.max(0, age) : 0;
  const urgent =
    order.sla === 'breached' ||
    order.sla === 'at_risk' ||
    (['placed', 'accepted', 'preparing'].includes(order.status) && safeAge >= 1200);
  if (!urgent && order.status !== 'ready') return;
  const kind = urgent ? 'attention' : 'ready';
  return {
    id: `order:${order.id}:${kind}`,
    title: `Order #${order.number} ${urgent ? 'needs attention' : 'is ready'}`,
    detail: `${outlet}${safeAge ? ` · ${Math.floor(safeAge / 60)} min elapsed` : ''}`,
    priority: urgent ? 'urgent' : 'ready',
    to,
    ageSeconds: safeAge,
  };
}
export function sortStaffAlerts(alerts: StaffAlert[]) {
  const rank = { urgent: 0, ready: 1, notice: 2 };
  return [...new Map(alerts.map((a) => [a.id, a])).values()].sort(
    (a, b) =>
      rank[a.priority] - rank[b.priority] ||
      b.ageSeconds - a.ageSeconds ||
      a.id.localeCompare(b.id),
  );
}
export function readAlertIds(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string').slice(-400)
      : [];
  } catch {
    return [];
  }
}
