export interface Outlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
}
export interface LiveOrder {
  id: string;
  number: string;
  outletId: string;
  status: string;
  placedAt: string;
  totalMinor: number;
  currency: string;
  paymentMethod: string;
  paymentState?: 'paid' | 'pending' | 'partial' | 'owner' | 'no_charge' | null;
  modified?: boolean;
  breakfast?: boolean;
  split?: boolean;
  discountMinor?: number;
  promotionMinor?: number;
  ageSeconds: number;
  sla: 'on_track' | 'at_risk' | 'breached';
  outlet: { nameI18n: Record<string, string> };
  items: Array<{ id: string; quantity: number; menuItemSnapshot: { name?: string } }>;
}
export interface LiveBoard {
  completedToday?: number;
  propertyId: string;
  totalInFlight: number;
  activeOrders: LiveOrder[];
}
export interface ManagerAction {
  id: string;
  action: string;
  amountMinor: number;
  reason: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  executionError: string | null;
  orderId?: string;
  order: { number: string; status: string; currency: string; outletId: string };
}
export interface ShiftReport {
  outletId?: string;
  compRate?: number;
  date: string;
  timeZone: string;
  totalOrders: number;
  completedOrders: number;
  voidedOrders: number;
  compedOrders: number;
  grossRevenueMinor: number;
  refundMinor: number;
  netRevenueMinor: number;
  averageOrderMinor: number;
  voidRate: number;
  deliveryTimeP50Seconds: number;
  deliveryTimeP95Seconds: number;
  topItems: Array<{ outletMenuItemId: string; name: string; quantity: number }>;
  peakHours: Array<{ hour: string; orderCount: number }>;
}
export interface StaffDirectoryEntry {
  id: string;
  name: string;
  email: string;
  roleAssignments: Array<{ role: string; outletId: string | null }>;
}
export interface StaffShift {
  id: string;
  userId: string;
  outletId: string | null;
  role: string;
  section: string | null;
  floor: string | null;
  startsAt: string;
  endsAt: string;
  status: string;
  notes: string | null;
  user: { id: string; name: string; email: string };
  outlet: { id: string; nameI18n: Record<string, string> } | null;
}
export interface PropertyAnalytics {
  currency: string;
  timeZone: string;
  from: string;
  to: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  grossRevenueMinor: number;
  refundMinor: number;
  netRevenueMinor: number;
  averageOrderMinor: number;
  cartStarts: number;
  placedCarts: number;
  abandonedCarts: number;
  conversionRate: number;
  averageRating: number | null;
  ratingCount: number;
  recommendationOpportunities: number;
  recommendationAttachments: number;
  recommendationAttachmentRate: number;
  reservationHandoffs: number;
  reservationHandoffSources: Array<{ source: 'guest_qr' | 'native_app'; count: number }>;
  daily: Array<{ date: string; orders: number; revenueMinor: number }>;
  peakHours: Array<{ hour: string; orderCount: number }>;
  outlets: Array<{ outletId: string; name: string; orders: number; revenueMinor: number }>;
  paymentMethods: Array<{ method: string; orderCount: number }>;
  items: Array<{
    outletMenuItemId: string;
    name: string;
    quantity: number;
    revenueMinor: number;
    orderCount: number;
  }>;
}

export type ManagerTab = 'live' | 'adjustments' | 'schedule' | 'report' | 'performance';
export type AdjustmentInput = {
  orderId: string;
  action: 'refund' | 'void' | 'comp';
  reason: string;
  amountMinor?: number;
  idempotencyKey: string;
};
export type ScheduleInput = {
  userId: string;
  outletId: string | null;
  role: string;
  section: string | null;
  floor: string | null;
  startsAt: string;
  endsAt: string;
  notes: string | null;
  status?: 'scheduled' | 'completed';
};
export const nameOf = (value: Record<string, string>) =>
  value.en ?? Object.values(value)[0] ?? 'Outlet';
export function money(minor: number, currency?: string) {
  if (!currency) return 'Currency unavailable';
  try {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}
export function duration(seconds: number) {
  const mins = Math.floor(Math.max(0, Number.isFinite(seconds) ? seconds : 0) / 60);
  if (mins >= 1440) return `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h`;
  if (mins >= 60) return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  return mins ? `${mins} min` : `${Math.max(0, Math.round(seconds))}s`;
}
export const human = (value: string) => value.replaceAll('_', ' ');
export function dayInZone(zone?: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function calendarDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + 'T00:00:00Z')) &&
    new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
  );
}
export function validRange(from: string, to: string) {
  return (
    calendarDate(from) &&
    calendarDate(to) &&
    from <= to &&
    (Date.parse(to) - Date.parse(from)) / 86400000 < 366
  );
}
export function localInput(iso: string) {
  const d = new Date(iso),
    pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function stamp(value: string, zone?: string) {
  return new Date(value).toLocaleString('en-GB', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
