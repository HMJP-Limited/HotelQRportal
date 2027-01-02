import { useIncoming } from '../desktop/incoming.js';
import { useTerminalFeeds, useTerminalReads } from '../desktop/inbox.js';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStaffOrderSound } from './use-staff-order-sound.js';
import { connectStaffRealtime } from './realtime.js';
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

export function useStaffAlerts(
  user: StaffIdentity,
  propertyId: string,
  outlets: AlertOutlet[],
  directory = outlets,
) {
  const sound = useStaffOrderSound(user.id);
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
    refetchIntervalInBackground: sound.enabled,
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
          `/api/v1/staff/outlet/${outlet.id}/${kind === 'kds' ? 'kds?routed=1' : 'ready-queue'}`,
        ),
      staleTime: 15_000,
      refetchInterval: sound.enabled && kind === 'kds' ? 10000 : 30000,
      refetchIntervalInBackground: sound.enabled && kind === 'kds',
      refetchOnWindowFocus: true,
      retry: 1,
    })),
  });
  const client = useQueryClient();
  const kitchenOutletIds = (
    propertyWide
      ? outlets.map((o) => o.id)
      : targets.filter((t) => t.kind === 'kds').map((t) => t.outlet.id)
  )
    .sort()
    .join(',');
  const soundWindow = useRef({ since: 0, ids: new Set<string>() });
  const lastChime = useRef(0);
  const playOnce = useCallback(
    (id: string) => {
      const { ids } = soundWindow.current;
      if (ids.has(id)) return;
      ids.add(id);
      if (ids.size > 2000) ids.delete(ids.values().next().value!);
      if (Date.now() - lastChime.current < 750) return;
      lastChime.current = Date.now();
      sound.play();
    },
    [sound.play],
  );
  const incoming = useIncoming(user, propertyId, directory, playOnce);
  useEffect(() => {
    soundWindow.current = { since: Date.now(), ids: new Set() };
  }, [user.id, propertyId]);
  // Muting the chime must never disconnect the visual arrival feed.
  const listen = incoming.enabled || (sound.enabled && !!kitchenOutletIds);
  useEffect(() => {
    if (!listen) return;
    const allowed = new Set(kitchenOutletIds.split(','));
    const socket = connectStaffRealtime();
    if (incoming.enabled) {
      const update = () => {
        void client.invalidateQueries({ queryKey: ['pos-incoming', user.id, propertyId] });
      };
      socket.on('orders.incoming', update);
      socket.on('connect', update);
    }
    socket.on('order.new', (order: AlertOrder) => {
      if (!order?.id || !order.outletId || !allowed.has(order.outletId)) return;
      if (propertyWide && !incoming.enabled) playOnce(order.id);
      void client.invalidateQueries({ queryKey: ['kds', order.outletId] });
      void client.invalidateQueries({ queryKey: ['dashboard-live', user.id, propertyId] });
    });
    return () => {
      socket.disconnect();
    };
  }, [
    incoming.enabled,
    listen,
    kitchenOutletIds,
    client,
    propertyId,
    user.id,
    propertyWide,
    playOnce,
  ]);
  // The same scoped queues cover staff working in polling mode. A newly opened
  // workspace never rings for the backlog, and a socket event wins only once.
  useEffect(() => {
    // On POS, use the guest-only inbox as the sound source for order takers.
    if (incoming.enabled || !sound.enabled || !kitchenOutletIds) return;
    const allowed = new Set(kitchenOutletIds.split(','));
    const inspect = (order: AlertOrder) => {
      if (
        ['placed', 'accepted', 'preparing'].includes(order.status) &&
        Math.max(
          ...[order.placedAt, order.kdsNotifiedAt, order.releaseAt].map((time) =>
            time ? Date.parse(time) || 0 : 0,
          ),
        ) >= Math.max(soundWindow.current.since, Date.now() - 90_000)
      )
        playOnce(order.id);
    };
    if (propertyWide) {
      for (const order of board.data?.activeOrders ?? [])
        if (allowed.has(order.outletId)) inspect(order);
    } else {
      queues.forEach((q, index) => {
        if (targets[index]?.kind === 'kds') q.data?.forEach(inspect);
      });
    }
  }, [
    incoming.enabled,
    listen,
    kitchenOutletIds,
    board.data,
    propertyWide,
    queues,
    targets,
    playOnce,
  ]);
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
  const terminal = useTerminalFeeds(user, outlets, propertyWide);
  const sorted = sortStaffAlerts([...alerts, ...terminal.alerts]);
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
  const { seen, localOnly } = useTerminalReads(user, outlets, sorted, readIds);
  const queries = [...(propertyWide && propertyId ? [board] : queues), ...terminal.queries];
  return {
    playOnce,
    alerts: sorted,
    incoming,
    canHearOrders: incoming.enabled || Boolean(kitchenOutletIds),
    sound,
    localOnly,
    unread: sorted.filter((a) => !seen.has(a.id)).length,
    isRead: (id: string) => seen.has(id),
    markRead,
    isLoading: queries.some((q) => q.isPending),
    isError: queries.some((q) => q.isError),
    isFetching: queries.some((q) => q.isFetching),
    updatedAt: queries.reduce((value, q) => Math.max(value, q.dataUpdatedAt), 0),
    refresh: () => Promise.all(queries.map((q) => q.refetch())),
  };
}
