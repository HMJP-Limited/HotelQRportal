import { useQueries } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import {
  orderAlert,
  staffOutletName,
  type AlertOrder,
  type AlertOutlet,
  type StaffAlert,
} from '../lib/staff-alerts.js';
import { pos } from './bridge.js';

type Kind = 'placed' | 'ready' | 'payment';
type Feed = { outlet: AlertOutlet; kind: Kind; path: string };
const permitted: Record<Kind, string[]> = {
  placed: ['waiter', 'kitchen', 'bar', 'manager', 'property_admin', 'group_admin'],
  ready: ['waiter', 'runner', 'manager', 'group_admin'],
  payment: ['cashier'],
};

function rolesAt(user: StaffIdentity, outlet: AlertOutlet) {
  return user.roles
    .filter((r) => r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outlet.id))
    .map((r) => r.role);
}

// The portal already watches kitchen and delivery queues. Add the missing
// native feeds without giving a waiter kitchen or payment access.
export function useTerminalFeeds(
  user: StaffIdentity,
  outlets: AlertOutlet[],
  propertyWide: boolean,
) {
  const feeds: Feed[] = [];
  if (pos)
    for (const outlet of outlets) {
      const roles = rolesAt(user, outlet);
      const kitchen = roles.some((role) =>
        ['kitchen', 'bar', 'manager', 'property_admin'].includes(role),
      );
      if (roles.includes('cashier'))
        feeds.push({
          outlet,
          kind: 'payment',
          path: '/staff/outlets/' + outlet.id + '/manual-payments',
        });
      if (propertyWide) continue;
      if (roles.includes('waiter') && !kitchen)
        feeds.push({
          outlet,
          kind: 'placed',
          path: '/staff/outlet/' + outlet.id + '/waiter-board',
        });
      if (kitchen && roles.some((role) => permitted.ready.includes(role)))
        feeds.push({ outlet, kind: 'ready', path: '/staff/outlet/' + outlet.id + '/ready-queue' });
    }
  const queries = useQueries({
    queries: feeds.map(({ path, kind, outlet }) => ({
      queryKey:
        kind === 'payment' ? ['manual-bills', outlet.id, ''] : ['terminal-feed', user.id, path],
      queryFn: async () => {
        const result = await api<AlertOrder[] | { orders: AlertOrder[] }>('/api/v1' + path);
        return Array.isArray(result) ? result : result.orders;
      },
      staleTime: 10000,
      refetchInterval: 30000,
      refetchIntervalInBackground: true,
      retry: 1,
    })),
  });
  const alerts: StaffAlert[] = [];
  queries.forEach(({ data }, index) => {
    const { outlet, kind } = feeds[index]!;
    for (const order of data ?? []) {
      if (kind === 'payment') {
        alerts.push({
          id: 'order:' + order.id + ':payment',
          title: 'Verify payment for #' + order.number,
          detail: staffOutletName(outlet),
          outletId: outlet.id,
          to: '/assisted-orders/cashier',
          priority: 'notice',
          ageSeconds: 0,
        });
      } else if (order.status === kind) {
        const alert = orderAlert(
          { ...order, outletId: outlet.id },
          staffOutletName(outlet),
          kind === 'ready' ? '/runner' : '/',
        );
        if (alert) alerts.push(alert);
      }
    }
  });
  return { queries, alerts };
}

export function useTerminalReads(
  user: StaffIdentity,
  outlets: AlertOutlet[],
  alerts: StaffAlert[],
  local: string[],
) {
  const groups = new Map<string, { outletId: string; kind: Kind; orders: Map<string, string> }>();
  if (pos)
    for (const alert of alerts) {
      const match = /^order:([0-9a-f-]{36}):(new|ready|payment)$/i.exec(alert.id);
      const outlet = outlets.find((o) => o.id === alert.outletId);
      if (!outlet || !match) continue;
      const kind = match[2] === 'new' ? 'placed' : (match[2] as Kind);
      if (!rolesAt(user, outlet).some((role) => permitted[kind].includes(role))) continue;
      const key = outlet.id + kind;
      if (!groups.has(key)) groups.set(key, { outletId: outlet.id, kind, orders: new Map() });
      groups.get(key)!.orders.set(match[1]!, alert.id);
    }
  const batches = Array.from(groups.values()).flatMap(({ outletId, kind, orders }) => {
    const all = [...orders.keys()].sort();
    return Array.from({ length: Math.ceil(all.length / 200) }, (_, index) => {
      const ids = all.slice(index * 200, index * 200 + 200);
      const read = ids.filter((id) => local.includes(orders.get(id)!));
      return { outletId, kind, ids, read, orders };
    });
  });
  const sync = useQueries({
    queries: batches.map(({ outletId, kind, ids, read, orders }) => ({
      queryKey: ['terminal-reads', user.id, outletId, kind, ids, read],
      queryFn: async () => {
        const result = await api<{ read: string[] }>('/api/v1/staff/mobile/inbox/' + outletId, {
          method: 'POST',
          body: JSON.stringify({ kind, ids, read }),
        });
        return result.read.flatMap((id) => (orders.has(id) ? [orders.get(id)!] : []));
      },
      staleTime: 15000,
      refetchInterval: 30000,
      retry: false,
    })),
  });
  const seen = new Set([...local, ...sync.flatMap((q) => q.data ?? [])]);
  const last = useRef(new Set<string>());
  const primed = useRef(false);
  useEffect(() => {
    if (!pos) return;
    const unseen = alerts.filter((a) => !seen.has(a.id));
    if (primed.current && unseen.some((a) => !last.current.has(a.id))) void pos.attention();
    primed.current = true;
    last.current = new Set(alerts.map((a) => a.id));
  });
  return { seen, localOnly: sync.some((q) => q.isError) };
}
