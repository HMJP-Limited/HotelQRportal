import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import type { StaffIdentity } from './auth.js';
import { hasStaffRole, isHotelOwner } from './staff-navigation.js';
import {
  orderAlert,
  readAlertIds,
  sortStaffAlerts,
  staffOutletName,
  type AlertOrder,
  type AlertOutlet,
  type StaffAlert,
} from './staff-alerts.js';

export function useStaffAlerts(user: StaffIdentity, propertyId: string, outlets: AlertOutlet[]) {
  const propertyWide =
    isHotelOwner(user) ||
    user.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        !r.outletId &&
        ['manager', 'property_admin'].includes(r.role),
    );
  const board = useQuery({
    queryKey: ['dashboard-live', user.id, propertyId],
    queryFn: () =>
      api<{
        activeOrders: Array<
          AlertOrder & { outletId: string; outlet: { nameI18n: Record<string, string> } }
        >;
      }>(`/api/v1/staff/property/${propertyId}/live`),
    enabled: Boolean(propertyId && propertyWide),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const targets = useMemo(
    () =>
      propertyWide
        ? []
        : outlets.flatMap<{ outlet: AlertOutlet; kind: 'kds' | 'runner' }>((outlet) => {
            const assignments = user.roles.filter(
              (r) =>
                r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outlet.id),
            );
            if (
              assignments.some((r) =>
                ['kitchen', 'bar', 'manager', 'property_admin'].includes(r.role),
              )
            )
              return [{ outlet, kind: 'kds' as const }];
            if (assignments.some((r) => ['runner', 'waiter'].includes(r.role)))
              return [{ outlet, kind: 'runner' as const }];
            return [];
          }),
    [propertyWide, outlets, user.roles],
  );
  const queues = useQueries({
    queries: targets.map(({ outlet, kind }) => ({
      queryKey: [kind, outlet.id],
      queryFn: () =>
        api<AlertOrder[]>(
          `/api/v1/staff/outlet/${outlet.id}/${kind === 'kds' ? 'kds' : 'ready-queue'}`,
        ),
      staleTime: 15_000,
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
      retry: 1,
    })),
  });
  const alerts: StaffAlert[] = [];
  if (propertyWide)
    for (const order of board.data?.activeOrders ?? []) {
      if (!outlets.some((outlet) => outlet.id === order.outletId)) continue;
      const alert = orderAlert(order, staffOutletName(order.outlet), '/manager');
      if (alert) alerts.push(alert);
    }
  queues.forEach((query, index) => {
    const target = targets[index]!;
    for (const order of query.data ?? []) {
      const alert = orderAlert(
        { ...order, outletId: target.outlet.id },
        staffOutletName(target.outlet),
        target.kind === 'kds' ? '/kds' : '/runner',
      );
      if (alert) alerts.push(alert);
    }
  });
  for (const outlet of outlets)
    if (!outlet.isAcceptingOrders)
      alerts.push({
        id: `outlet:${outlet.id}:paused:${outlet.pausedReason ?? ''}`,
        title: `${staffOutletName(outlet)} is paused`,
        detail: outlet.pausedReason || 'Not accepting new orders',
        priority: 'notice',
        to: hasStaffRole(user, 'manager', 'property_admin') ? '/manager' : '/',
        ageSeconds: 0,
        outletId: outlet.id,
      });
  const sorted = sortStaffAlerts(alerts);
  const storageKey = `hotelqr.staff.alerts.read.${user.id}.${propertyId}`;
  const [readState, setReadState] = useState({ key: storageKey, ids: readAlertIds(storageKey) });
  const readIds = readState.key === storageKey ? readState.ids : readAlertIds(storageKey);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey)
        setReadState({ key: storageKey, ids: readAlertIds(storageKey) });
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey]);
  const markRead = (ids: string[]) => {
    const next = [...new Set([...readAlertIds(storageKey), ...readIds, ...ids])].slice(-400);
    setReadState({ key: storageKey, ids: next });
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Reading alerts remains available when storage is restricted. */
    }
  };
  const queries = propertyWide && propertyId ? [board] : queues;
  return {
    alerts: sorted,
    unread: sorted.filter((a) => !readIds.includes(a.id)).length,
    isRead: (id: string) => readIds.includes(id),
    markRead,
    isLoading: queries.some((q) => q.isPending),
    isError: queries.some((q) => q.isError),
    isFetching: queries.some((q) => q.isFetching),
    updatedAt: queries.reduce((value, q) => Math.max(value, q.dataUpdatedAt), 0),
    refresh: () => Promise.all(queries.map((q) => q.refetch())),
  };
}
