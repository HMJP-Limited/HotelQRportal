import { Alert, AppState, Linking } from 'react-native';
import * as Store from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import type { Client } from './client';

export const appVersion = '1.0.9';
const messages = {
  current: 'Up to date',
  unassigned: 'No update assigned',
  ready: 'Update available',
  pending: 'Sync orders and resolve pending payments or actions first',
  printing: 'Finish printing and sync print results first',
  open_shift: 'Close your cashier shift first',
  scheduled: 'Scheduled',
  paused: 'Updates paused by the hotel',
};
type Check = {
  status: keyof typeof messages;
  target: string | null;
  url?: string;
  window?: string;
  notes?: string;
  minutes: number;
};
export function useUpdates(client: Client, online: boolean) {
  const [detail, set] = useState('Check for updates');
  const request = useRef(() => {});
  useEffect(() => {
    if (!online) {
      set('Connect and unlock to check for updates');
      return;
    }
    let active = true,
      busy = false;
    let timer: ReturnType<typeof setTimeout>;
    const valid = () => active && !client.closed && AppState.currentState === 'active';
    async function check(manual = false, expected?: string) {
      if (!valid() || busy) return;
      busy = true;
      clearTimeout(timer);
      if (manual) set('Checking…');
      let minutes = 5;
      try {
        const result: Check = await client.api('/staff/mobile/update', client.updateHolds());
        if (!valid()) return;
        if (!Object.prototype.hasOwnProperty.call(messages, result.status))
          throw Error('Invalid response');
        minutes = Math.min(120, Math.max(1, Number(result.minutes) || 30));
        const label = [
          messages[result.status],
          result.status === 'ready' ? result.target : result.window,
        ]
          .filter(Boolean)
          .join(' · ');
        set(label);
        if (result.status !== 'ready' || !result.target || !result.url) {
          if (manual) Alert.alert('Staff app ' + appVersion, label);
          return;
        }
        const target = result.target;
        const url = new URL(result.url);
        if (url.protocol !== 'https:' || url.username || url.password)
          throw Error('Invalid update URL');
        const holds = client.updateHolds();
        if (holds.pending || holds.printing) {
          set(holds.printing ? messages.printing : messages.pending);
          return;
        }
        // Never follow a stale prompt after an assignment or release link changed.
        const offer = target + ' ' + result.url;
        if (expected === offer) {
          await Linking.openURL(result.url);
          return;
        }
        const key = 'release.notice.' + client.user.id;
        if (!manual && Store.getItem(key) === target) return;
        Store.setItem(key, target);
        Alert.alert(
          'HotelQR Staff ' + target,
          [
            result.notes,
            'Finish your work and check printed copies before updating. Open ' +
              url.hostname +
              ' to install the approved version.',
          ]
            .filter(Boolean)
            .join('\n\n'),
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Open update', onPress: () => void check(true, offer) },
          ],
        );
      } catch {
        if (valid()) {
          set('Update check unavailable · Retry');
          if (manual)
            Alert.alert(
              'Update unavailable',
              'Check your connection or contact the hotel administrator.',
            );
        }
      } finally {
        busy = false;
        if (active) timer = setTimeout(() => void check(), minutes * 60000);
      }
    }
    request.current = () => void check(true);
    void check();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      request.current = () => {};
      clearTimeout(timer);
      listener.remove();
    };
  }, [client, online]);
  return { detail, check: () => request.current() };
}
