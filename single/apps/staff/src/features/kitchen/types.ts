import type { OrderTiming } from '../order-times';
export type KitchenStation = 'general' | 'hot' | 'cold' | 'bar' | 'pastry';
export interface Outlet {
  propertyId: string;
  id: string;
  nameI18n: Record<string, string>;
  isAcceptingOrders: boolean;
  pausedReason: string | null;
  daypartOverride: string | null;
  daypartOverrideUntil: string | null;
}
export interface TicketItem {
  id: string;
  outletMenuItemId: string;
  quantity: number;
  status: string;
  menuItemSnapshot: {
    serviceType?: string | null;
    name?: string;
    notes?: string | null;
    allergenTags?: string[];
    modifiers?: Array<{ optionId: string; qty?: number }>;
    allergenAcknowledgements?: string[];
  };
  outletMenuItem: {
    availability86s: Array<{ id: string; reason: string | null }>;
    kitchenStation: KitchenStation;
  };
}
export interface Ticket extends OrderTiming {
  route?: {
    property: string;
    destination: string;
    origin: string;
    section: string;
    printState: string;
  };
  split?: boolean;
  breakfast?: boolean;
  modified?: boolean;
  discountMinor?: number;
  promotionMinor?: number;
  mixedStation?: boolean;
  allergensEnabled?: boolean;
  id: string;
  number: string;
  dailyNumber?: string;
  status: string;
  revision: number;
  placedAt: string;
  releaseAt?: string | null;
  acceptedAt?: string | null;
  scheduledFor: string | null;
  notes: string | null;
  items: TicketItem[];
  printJob: {
    status: 'pending' | 'printing' | 'failed' | 'printed' | 'dlq';
    attempts: number;
    lastError: string | null;
    printedAt: string | null;
  } | null;
}
export interface AllergyMessage {
  id: string;
  orderId: string;
  senderType: 'guest' | 'kitchen';
  senderName: string;
  body: string;
  createdAt: string;
}
export interface KitchenCommand {
  path: string;
  method?: string;
  body?: unknown;
}
export interface KitchenPrompt extends KitchenCommand {
  title: string;
  description: string;
  confirm: string;
  reason?: boolean;
  danger?: boolean;
  ticketId?: string;
}
export const stations = [
  ['all', 'All stations'],
  ['general', 'General'],
  ['hot', 'Hot kitchen'],
  ['cold', 'Cold kitchen'],
  ['bar', 'Bar'],
  ['pastry', 'Pastry'],
] as const;
export const stationName = (value: string) => stations.find(([id]) => id === value)?.[1] ?? value;
export const outletName = (outlet: Outlet) =>
  outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0] ?? 'Outlet';
export const hasAllergy = (ticket: Ticket) =>
  ticket.items.some((item) =>
    Boolean(
      item.menuItemSnapshot.allergenTags?.length ||
      item.menuItemSnapshot.allergenAcknowledgements?.length,
    ),
  );
export const hasPrintIssue = (ticket: Ticket) =>
  Boolean(ticket.printJob && ['failed', 'dlq'].includes(ticket.printJob.status));
export function ageMinutes(ticket: Ticket, now: number) {
  const placed = new Date(ticket.executiveRequestedAt ?? ticket.placedAt).getTime();
  return Number.isFinite(placed) ? Math.max(0, Math.floor((now - placed) / 60_000)) : null;
}
export function duration(minutes: number | null) {
  if (minutes === null) return 'Time unavailable';
  if (minutes >= 1440)
    return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes} min`;
}

export function advanceTicket(t: Ticket, to: 'accepted' | 'preparing' | 'ready'): KitchenCommand {
  if (t.route)
    return {
      path: '/api/v1/staff/pos-operations/' + t.route.property + '/tickets/' + t.id,
      method: 'POST',
      body: {
        action: { accepted: 'accept', preparing: 'prepare', ready: 'ready' }[to],
        revision: t.revision,
      },
    };
  const base = '/api/v1/staff/orders/' + t.id;
  return to === 'accepted'
    ? { path: base + '/accept' }
    : { path: base + '/status', method: 'PATCH', body: { status: to } };
}
