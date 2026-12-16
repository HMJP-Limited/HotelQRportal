import {
  exchangeReads,
  mergeInbox,
  readEntries,
  sources,
  titles,
  type Entry,
  type Kind,
} from './inbox';
import * as push from './push';
import * as Store from 'expo-secure-store';

import { AppState, Platform } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { type Outlet } from './policy';
import { Failure, type Client } from './client';
export function useAlerts(client: Client, o: Outlet, online: boolean, tick: number) {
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
        const result = await client.api('/staff/mobile/session', {
          platform: Platform.OS,
          version: '1.0.2',
          fcmToken,
        });
        if (!valid || client.closed) return;
        const registered = !!fcmToken && !!result.notifications;
        push.enable(registered);
        pushed(registered);
        if (allowed && Platform.OS === 'android' && !registered && !retry)
          retry = setTimeout(sync, 60000);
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
    const listener = push.onToken(() => void sync());
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => {
      valid = false;
      clearTimeout(retry);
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
        if (valid) error(results.some((r) => r.status === 'rejected'));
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
    const receipt = push.onAlert(run);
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
    on,
    remote,
    toggle,
    changing,
    supported: !!feeds.length,
    entries,
    unread,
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
