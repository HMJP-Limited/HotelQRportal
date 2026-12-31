export interface Outlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
}
export interface RunnerItem {
  id: string;
  quantity: number;
  outletMenuItemId: string;
  status: string;
  menuItemSnapshot: {
    name?: string;
    allergenTags?: string[];
    allergenAcknowledgements?: string[];
    notes?: string | null;
  };
}
export interface RunnerTicket {
  revision?: number;
  id: string;
  number: string;
  status: string;
  notes?: string | null;
  placedAt?: string;
  readyAt: string | null;
  claimedByStaff: string | null;
  routeRank?: number;
  routeGroup?: string;
  recommendedRunnerId?: string;
  recommendedForCurrentRunner?: boolean;
  room: {
    number: string;
    floor: string | null;
    wing: string | null;
    section: string | null;
    directions: string | null;
    mapUrl: string | null;
  } | null;
  table: {
    label: string;
    section: string | null;
    directions: string | null;
    mapUrl: string | null;
  } | null;
  items: RunnerItem[];
  deliveryProof: { id: string; status: 'pending' | 'confirmed' } | null;
  deliveryExceptions?: Array<{
    orderItemId: string;
    type: string;
    status: string;
    reason: string;
    substituteSnapshot: { name?: string; allergenTags?: string[] } | null;
  }>;
}
export interface ReplacementItem {
  id: string;
  name: string;
  allergenTags: string[];
}
export interface ServiceRequest {
  reviewAt?: string | null;
  paid?: boolean;
  completionNote?: string | null;
  team?: string;
  printed?: boolean;
  escalatedAt?: string | null;
  id: string;
  type:
    'waiter' | 'bill' | 'housekeeping' | 'towels' | 'concierge' | 'spa' | 'laundry' | 'maintenance';
  status: 'open' | 'claimed' | 'completed';
  locationLabel: string;
  assignedSection: string | null;
  assignedStaffId: string | null;
  details: string | null;
  quantity: number | null;
  requestedFor: string | null;
  createdAt: string;
}
export interface RunnerOperation {
  path: string;
  body?: unknown;
  label: string;
}
export const requestLabels: Record<ServiceRequest['type'], string> = {
  waiter: 'Team member requested',
  bill: 'Bill requested',
  housekeeping: 'Housekeeping requested',
  towels: 'Fresh towels requested',
  concierge: 'Concierge request',
  spa: 'Spa appointment request',
  laundry: 'Laundry request',
  maintenance: 'Maintenance request',
};
export const outletName = (o: Outlet) => o.nameI18n.en ?? Object.values(o.nameI18n)[0] ?? 'Outlet';
export const destination = (t: RunnerTicket) =>
  t.room ? `Room ${t.room.number}` : t.table ? `Table ${t.table.label}` : 'Outlet pickup';
export const locationDetails = (t: RunnerTicket) =>
  t.room
    ? [t.room.floor ? `Floor ${t.room.floor}` : null, t.room.wing, t.room.section]
        .filter(Boolean)
        .join(' · ')
    : (t.table?.section ?? 'Collect at the outlet');
export const stageName = (t: RunnerTicket) =>
  t.status === 'ready'
    ? 'Ready for collection'
    : t.status === 'out_for_delivery'
      ? 'On the way'
      : t.status === 'partial_void'
        ? 'Delivery adjustment'
        : t.status.replaceAll('_', ' ');
export const hasAllergens = (t: RunnerTicket) =>
  t.items.some(
    (i) =>
      i.menuItemSnapshot.allergenTags?.length ||
      i.menuItemSnapshot.allergenAcknowledgements?.length,
  );
export const hasIssue = (t: RunnerTicket) =>
  t.status === 'partial_void' ||
  t.items.some((i) => ['missing', 'substituted', 'void'].includes(i.status)) ||
  Boolean(t.deliveryExceptions?.length);
export function elapsed(value: string | null, now: number) {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? Math.max(0, Math.floor((now - time) / 60_000)) : null;
}
export function duration(minutes: number | null) {
  if (minutes === null) return 'Time unavailable';
  if (minutes >= 1440)
    return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes} min`;
}
export function mapUrl(t: RunnerTicket) {
  try {
    const url = new URL((t.room ?? t.table)?.mapUrl ?? '');
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
