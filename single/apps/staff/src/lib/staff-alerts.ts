import type { StaffPage } from './staff-navigation.js';
export interface StaffAlert {
  id: string;
  title: string;
  detail: string;
  priority: 'urgent' | 'ready' | 'notice';
  to: StaffPage;
  ageSeconds: number;
  outletId?: string;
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
  table?: { label: string } | null;
  room?: { number: string } | null;
  ageSeconds?: number;
  outletId?: string;
  sla?: string;
  placedAt?: string;
  kdsNotifiedAt?: string | null;
  releaseAt?: string | null;
  readyAt?: string | null;
  scheduledFor?: string | null;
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
    (!order.sla &&
      !(order.scheduledFor && Date.parse(order.scheduledFor) > now) &&
      ['placed', 'accepted', 'preparing'].includes(order.status) &&
      safeAge >= 1200);
  if (!urgent && !['ready', 'placed'].includes(order.status)) return;
  const location = order.table?.label
    ? order.table.label.replace(/^(?!table\b)/i, 'Table ')
    : order.room?.number
      ? order.room.number.replace(/^(?!room\b)/i, 'Room ')
      : '';
  const kind = urgent ? 'attention' : order.status === 'placed' ? 'new' : 'ready';
  return {
    id: `order:${order.id}:${kind}`,
    title: `Order #${order.number} ${urgent ? 'needs attention' : order.status === 'placed' ? 'is waiting for acceptance' : 'is ready'}`,
    detail: `${outlet}${location ? ' · ' + location : ''}${safeAge ? ` · ${Math.floor(safeAge / 60)} min elapsed` : ''}`,
    priority: urgent ? 'urgent' : order.status === 'placed' ? 'notice' : 'ready',
    to,
    outletId: order.outletId,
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
