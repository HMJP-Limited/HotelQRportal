import { useSyncExternalStore } from 'react';
import { deskSetting, pos } from '../desktop/bridge.js';

function subscribe(fn: () => void) {
  window.addEventListener('storage', fn);
  window.addEventListener('hotelqr:split-station', fn);
  return () => {
    window.removeEventListener('storage', fn);
    window.removeEventListener('hotelqr:split-station', fn);
  };
}
// Device preference only. The API independently limits tickets and actions by role.
export function useSplitStation(property: string, user: string) {
  const key = 'hotelqr.split.' + property + '.' + (pos ? deskSetting('name') : user);
  const fixed = deskSetting('outlet');
  const session = 'hotelqr.split.order.' + property + '.' + user;
  const station = useSyncExternalStore(
    subscribe,
    () => fixed || localStorage.getItem(key) || sessionStorage.getItem(session) || '',
  );
  const printKey = 'hotelqr.split.print.' + property + '.' + user;
  const auto = useSyncExternalStore(subscribe, () => sessionStorage.getItem(printKey) || '');
  const notify = () => window.dispatchEvent(new Event('hotelqr:split-station'));
  return {
    fixed,
    station,
    auto,
    choose: (id: string) => {
      if (fixed) return;
      localStorage.setItem(key, id);
      sessionStorage.removeItem(printKey);
      notify();
    },
    printAt: (id: string) => {
      sessionStorage.setItem(printKey, id);
      notify();
    },
  };
}
export function orderStation(property: string, user: string, id: string) {
  sessionStorage.setItem('hotelqr.split.order.' + property + '.' + user, id);
  window.dispatchEvent(new Event('hotelqr:split-station'));
}
