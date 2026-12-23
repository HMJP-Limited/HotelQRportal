import {
  exchangeReads,
  mergeInbox,
  readEntries,
  sources,
  titles,
  type Entry,
  type Kind,
} from './inbox';
import { reminderPriority } from './release';
import { feedback } from './feedback';
import { toneFor, playTone } from './tones';
import * as push from './push';
import * as Store from 'expo-secure-store';

import { appVersion, useUpdates } from './updates';
import { NativeModules, AppState, Platform } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { type Outlet } from './policy';
import { Failure, type Client } from './client';
type Review = {
  help?: { id: string; name: string; createdAt: string }[];
  minutes: number;
  counts: { kind: 'placed' | 'ready' | 'payment'; through: string; count: number }[];
};
export function useAlerts(
  client: Client,
  o: Outlet,
  online: boolean,
  tick: number,
  idle?: () => number,
) {
  const updates = useUpdates(client, online, o, idle);
  const key = 'alerts.' + client.user.id;
  const [on, set] = useState(() => Store.getItem(key) === 'yes');
  const [remote, pushed] = useState(false);
  const feeds = sources(client.user, o);
  const scopeKey =
    o.id +
    '-' +
    feeds.map((f) => f.path).join('|') +
    '-' +
    client.user.roles
      .filter((r) => !r.outletId || r.outletId === o.id)
      .map((r) => r.role)
      .sort()
      .join('.');
  const supervisor = client.user.roles.some(
    (r) =>
      r.propertyId === o.propertyId &&
      ['manager', 'property_admin', 'group_admin'].includes(r.role) &&
      (!r.outletId || (r.role !== 'group_admin' && r.outletId === o.id)),
  );
  const reviewPath = '/staff/mobile/inbox/supervisor/' + o.id;
  const [snapshot, snapshotSet] = useState<{ key: string; value?: Review }>();
  const supervision =
    supervisor && online && snapshot?.key === scopeKey ? snapshot.value : undefined;
  const revision = useRef(0);
  async function updateReview(body: unknown) {
    if (!supervisor || !online) throw Error('Check your access.');
    const value = await client.api(reviewPath, body);
    revision.current++;
    if (!client.closed) snapshotSet({ key: scopeKey, value });
  }
  const cached = () => client.read(o, 'history');
  const read = (): Entry[] => {
    const data = cached();
    return data?.scope === scopeKey ? data.entries : [];
  };
  const save = (entries: Entry[]) => {
    client.save(o, 'history', { scope: scopeKey, entries });
    client.onChange();
  };
  const entries = feeds.length ? read() : [];
  const unread = entries.filter((e) => !e.read).length;
  const [localOnly, local] = useState(false);
  const generation = useRef(tick);
  generation.current = tick;
  const [failed, error] = useState(false);
  const [busy, working] = useState(false);
  const runner = useRef(() => {});
  const refresh = () => runner.current();
  const sound = useRef({ on, remote });
  sound.current = { on, remote };
  const [changing, change] = useState(false);
  async function toggle() {
    if (changing) return;
    change(true);
    try {
      await configure();
    } finally {
      change(false);
    }
  }
  async function configure() {
    if (!on) {
      if (!(await push.permission(true))) throw Error('Allow notifications in settings');
      await push.local('placed', o.id, 'Staff alerts enabled', 'Sound check');
    } else {
      push.enable(false);
      pushed(false);
    }
    Store.setItem(key, on ? 'no' : 'yes');
    set(!on);
  }
  useEffect(() => {
    if (!online) return;
    let valid = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let again = false;
    async function sync() {
      if (!valid || client.closed) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      clearTimeout(retry);
      try {
        const allowed = on && (await push.permission());
        if (!valid) return;
        if (on && !allowed) {
          Store.setItem(key, 'no');
          push.enable(false);
          set(false);
          pushed(false);
          return;
        }
        let fcmToken: string | null = null;
        if (allowed) {
          try {
            fcmToken = await push.token();
          } catch {
            if (valid) retry = setTimeout(sync, 60000);
          }
        }
        if (!valid || client.closed) return;
        const diagnostics = await NativeModules.HotelPrinter?.diagnostics?.();
        const previous = Store.getItem('last.failure');
        const exit =
          diagnostics?.at && String(diagnostics.at) !== Store.getItem('last.exit')
            ? diagnostics.exit
            : null;
        const failure =
          previous === 'render' ? previous : ['runtime', 'memory'].includes(exit) ? exit : null;
        if (!valid || client.closed) return;
        const result = await client.api('/staff/mobile/session', {
          platform: Platform.OS,
          version: appVersion,
          pendingPrints: Math.min(
            9999,
            client.outlets.reduce(
              (total, x) =>
                total +
                ['review-print:', 'spool:', 'receipt-queue:'].reduce(
                  (n, k) => n + client.records(x, k).length,
                  0,
                ),
              0,
            ),
          ),
          ...(Platform.OS === 'ios'
            ? fcmToken
              ? { apnsToken: fcmToken }
              : { fcmToken: null }
            : { fcmToken }),
          ...(failure ? { failure } : {}),
        });
        if (!valid || client.closed) return;
        Store.setItem('last.failure', '');
        if (diagnostics?.at) Store.setItem('last.exit', String(diagnostics.at));
        const registered = !!fcmToken && !!result.notifications;
        push.enable(registered);
        pushed(registered);
        if (allowed && !registered && !retry) retry = setTimeout(sync, 60000);
      } catch {
        if (valid) {
          pushed(false);
          clearTimeout(retry);
          retry = setTimeout(sync, 60000);
        }
      } finally {
        running = false;
        if (again) {
          again = false;
          void sync();
        }
      }
    }
    void sync();
    const checkIn = setInterval(() => {
      if (AppState.currentState === 'active' && !client.paused) void sync();
    }, 180000);
    const listener = push.onToken(() => void sync());
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => {
      valid = false;
      clearTimeout(retry);
      clearInterval(checkIn);
      listener.remove();
      active.remove();
    };
  }, [client, on, online]);

  useEffect(() => {
    error(false);
    working(false);
    if (!online || !feeds.length) return;
    let valid = true,
      running = false,
      again = false;
    let retrySyncAt = 0;
    let lastPush = 0;
    const primed = new Set<Kind>();
    const allowed = () => valid && !client.closed && client.outlets.some((x) => x.id === o.id);
    async function check() {
      if (!allowed() || AppState.currentState === 'background') return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      working(true);
      try {
        if (supervisor) {
          const rev = revision.current;
          try {
            const value = await client.api(reviewPath);
            if (allowed() && rev === revision.current) snapshotSet({ key: scopeKey, value });
          } catch {
            if (allowed() && rev === revision.current) snapshotSet({ key: scopeKey });
          }
          if (!allowed()) return;
        }
        const results = await Promise.allSettled(
          feeds.map(async (feed) => {
            const response = await client.queue(o, feed.path, generation.current);
            if (!allowed() || !sources(client.user, o).some((s) => s.path === feed.path)) return;
            const rows = response.orders ?? response;
            if (!Array.isArray(rows)) throw Error('Invalid queue');
            const current = read();
            const next = mergeInbox(current, feed.type, rows, Date.now());
            if (
              next.fresh.length ||
              next.entries.length !== current.length ||
              next.entries.some((e, i) => e !== current[i])
            )
              save(next.entries);
            const initial = !primed.has(feed.type);
            if (
              Date.now() >= retrySyncAt &&
              next.entries.some((e) => e.type === feed.type && !e.resolved)
            ) {
              try {
                const seen = await exchangeReads(next.entries, feed.type, (body) =>
                  client.api('/staff/mobile/inbox/' + o.id, body),
                );
                if (!allowed()) return;
                const latest = read();
                if (latest.some((e) => !e.synced && seen.has(e.id)))
                  save(
                    latest.map((e) => (seen.has(e.id) ? { ...e, read: true, synced: true } : e)),
                  );
                local(false);
              } catch (e) {
                if (!allowed()) return;
                local(true);
                retrySyncAt =
                  Date.now() + (e instanceof Failure && e.status === 404 ? 300000 : 15000);
              }
            }
            if (!allowed()) return;
            const unreadIds = new Set(
              read()
                .filter((e) => !e.read)
                .map((e) => e.id),
            );
            const fresh = next.fresh.filter((e) => unreadIds.has(e.id));
            primed.add(feed.type);
            const { on, remote } = sound.current;
            const serverSends = remote;
            if (remote && Date.now() - lastPush < 4000) return;
            if (
              !initial &&
              fresh.length &&
              on &&
              AppState.currentState === 'active' &&
              playTone(toneFor(client.user.id, feed.type), client.user.id)
            ) {
              feedback(client.user.id, false, feed.type);
              return;
            }
            if (!initial && fresh.length && on && !serverSends) {
              await push.local(
                feed.type,
                o.id,
                titles[feed.type],
                'Open the staff inbox to review · ' + fresh.length,
              );
            }
          }),
        );
        let notificationFailed = false;
        if (
          allowed() &&
          sound.current.on &&
          client.read(o, 'repeat') === true &&
          AppState.currentState === 'active'
        ) {
          const now = Date.now();
          const interval = 60000 * (Number(Store.getItem('repeatMinutes.' + client.user.id)) || 2);
          const pending = read().filter(
            (e) =>
              !e.read &&
              !e.resolved &&
              now - e.time >= interval &&
              feeds.some((f, i) => f.type === e.type && results[i]?.status === 'fulfilled'),
          );
          if (pending.length && now - (client.read(o, 'reminded') ?? 0) >= interval) {
            const first = pending.sort(
              (a, b) => reminderPriority(b, now, interval) - reminderPriority(a, now, interval),
            )[0]!;
            const minutes = Math.floor((now - first.time) / 60000);
            const overdue = now - first.time >= Math.max(interval * 3, 300000);
            if (overdue) {
              feedback(client.user.id, false, first.type);
              playTone(toneFor(client.user.id, first.type), client.user.id);
            }
            await Promise.resolve(
              push.local(
                first.type,
                o.id,
                overdue ? 'Overdue service alerts' : 'Unread service alerts',
                titles[first.type] +
                  ' · ' +
                  pending.length +
                  ' waiting · ' +
                  minutes +
                  ' min · ' +
                  (overdue ? 'Check with your supervisor' : 'Open the inbox'),
              ),
            )
              .then(() => {
                if (allowed()) client.save(o, 'reminded', now);
              })
              .catch(() => {
                notificationFailed = true;
              });
          }
        }
        if (valid) error(notificationFailed || results.some((r) => r.status === 'rejected'));
      } finally {
        running = false;
        if (valid) {
          working(false);
          if (again) {
            again = false;
            void check();
          }
        }
      }
    }
    const run = () => void check();
    runner.current = run;
    const timer = setInterval(run, 15000);
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    const receipt = push.onAlert(() => {
      Store.setItem('device.lastPush', String(Date.now()));
      lastPush = Date.now();
      run();
    });
    return () => {
      valid = false;
      runner.current = () => {};
      clearInterval(timer);
      active.remove();
      receipt.remove();
    };
  }, [client, scopeKey, online]);
  useEffect(() => {
    runner.current();
  }, [tick, scopeKey, online, client]);
  return {
    supervisor,
    supervision,
    updateReview,
    updates,
    supervisionFailed: snapshot?.key === scopeKey && !snapshot.value,
    on,
    remote,
    toggle,
    changing,
    supported: !!feeds.length,
    entries,
    unread,
    escalated:
      (supervision?.counts.reduce((sum, c) => sum + c.count, 0) ?? 0) +
      (supervision?.help?.length ?? 0),
    failed,
    localOnly,
    busy,
    refresh,
    mark: (id?: string) => {
      save(readEntries(read(), id));
      refresh();
    },
    feeds,
  };
}
export type Alerts = ReturnType<typeof useAlerts>;
