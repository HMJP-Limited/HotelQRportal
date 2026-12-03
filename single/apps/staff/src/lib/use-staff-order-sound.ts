import { useEffect, useState } from 'react';
import { useOrderChime } from '@hotelqr/auth-ui/order-chime';

function readPreference(key: string) {
  try {
    return localStorage.getItem(key) === 'on';
  } catch {
    return false;
  }
}

export function useStaffOrderSound(userId: string) {
  const key = 'hotelqr.staff.new-order-sound.' + userId;
  const [preferred, setPreferred] = useState(() => readPreference(key));
  const { enabled, failed, start, stop, play } = useOrderChime();
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) setPreferred(readPreference(key));
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  useEffect(() => {
    if (!preferred) {
      stop();
      return;
    }
    void start();
  }, [preferred, start, stop]);
  useEffect(() => {
    if (!preferred || enabled) return;
    // Some browsers suspend a restored audio context until the first interaction.
    const unlock = () => {
      void start();
    };
    window.addEventListener('click', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('click', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, [preferred, enabled, start]);
  function toggle() {
    const next = !preferred;
    setPreferred(next);
    try {
      if (next) localStorage.setItem(key, 'on');
      else localStorage.removeItem(key);
    } catch {
      // Staff can still use sounds for this visit with restricted browser storage.
    }
    if (next) void start(true);
    else stop();
  }
  return { enabled, preferred, failed, play, toggle };
}
