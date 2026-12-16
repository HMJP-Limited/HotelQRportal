import * as N from 'expo-notifications';
import * as Store from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { freshIds, scope, type Outlet } from './policy';
import { type Client } from './client';
N.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});
const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
export function useAlerts(client: Client, o: Outlet, online: boolean) {
  const key = 'alerts.' + client.user.id;
  const [on, set] = useState(() => Store.getItem(key) === 'yes');
  const [remote, pushed] = useState(false);
  const previous = useRef(new Map<string, Set<string>>());
  const access = scope(client.user, o);
  const kitchen = access.has('kitchen', 'bar', 'manager', 'property_admin');
  const delivery = access.has('runner', 'waiter', 'manager');
  const waiter = !kitchen && access.has('waiter');
  async function toggle() {
    if (!on) {
      if (Platform.OS === 'android')
        for (const [id, title] of Object.entries({
          placed: 'New orders',
          ready: 'Ready for collection',
        }))
          await N.setNotificationChannelAsync(id, {
            name: title,
            importance: N.AndroidImportance.HIGH,
            sound: 'default',
            vibrationPattern: [0, 200, 100, 200],
          });
      if (!(await N.requestPermissionsAsync()).granted)
        throw Error('Allow notifications in settings');
      await N.scheduleNotificationAsync({
        content: { title: 'Staff alerts enabled', body: 'Sound check', sound: 'default' },
        trigger: Platform.OS === 'android' ? { channelId: 'placed' } : null,
      });
    } else {
      if (projectId)
        await client.api('/staff/mobile/session', {
          version: '1.0.0',
          platform: Platform.OS,
          pushToken: null,
        });
      pushed(false);
      await N.dismissAllNotificationsAsync();
    }
    Store.setItem(key, on ? 'no' : 'yes');
    set(!on);
  }
  useEffect(() => {
    if (!online) return;
    let valid = true;
    const register = async () => {
      const pushToken =
        on && projectId ? (await N.getExpoPushTokenAsync({ projectId })).data : null;
      if (!valid) return;
      const result = await client.api('/staff/mobile/session', {
        platform: Platform.OS,
        version: '1.0.0',
        pushToken,
      });
      if (valid) pushed(!!result.notifications);
    };
    void register().catch(() => {
      if (valid) pushed(false);
    });
    return () => {
      valid = false;
    };
  }, [client, on, online]);
  useEffect(() => {
    if (!online || (!kitchen && !delivery)) return;
    let valid = true,
      busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        for (const type of [
          ...(kitchen || waiter ? ['placed'] : []),
          ...(delivery ? ['ready'] : []),
        ]) {
          const path = type === 'ready' ? 'ready-queue' : waiter ? 'waiter-board' : 'kds';
          const data = await client.api('/staff/outlet/' + o.id + '/' + path);
          if (!valid || client.closed) return;
          const rows = (data.orders ?? data).filter((r: any) => r.status === type);
          const id = o.id + type;
          const added = freshIds(previous.current.get(id), rows);
          previous.current.set(id, new Set(rows.map((r: any) => r.id)));
          if (added.length) {
            const time = Date.now();
            const history = client.read(o, 'history') ?? [];
            const entries = added.map((r: any) => ({
              id: r.id + type,
              type,
              time,
              text: r.number + ' · ' + (type === 'ready' ? 'Ready for collection' : 'New order'),
            }));
            client.save(
              o,
              'history',
              [
                ...entries,
                ...history.filter((r: any) => !entries.some((e: any) => e.id === r.id)),
              ].slice(0, 50),
            );
            client.onChange();
          }
          if (added.length && on && !remote)
            await N.scheduleNotificationAsync({
              content: {
                title: o.nameI18n.en,
                body: added.length + (type === 'ready' ? ' ready for collection' : ' new orders'),
                sound: 'default',
              },
              trigger: Platform.OS === 'android' ? { channelId: type } : null,
            });
        }
      } finally {
        busy = false;
      }
    };
    const run = () => void check().catch(() => {});
    run();
    const timer = setInterval(run, 15000);
    return () => {
      valid = false;
      clearInterval(timer);
    };
  }, [on, client, o.id, online, kitchen, delivery, waiter, remote]);
  return { on, remote, toggle, supported: kitchen || delivery };
}
