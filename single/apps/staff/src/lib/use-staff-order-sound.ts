import { tones } from '../desktop/tones.js';
import { pos } from '../desktop/bridge.js';
import { useEffect, useState } from 'react';
import { useOrderChime } from '@hotelqr/auth-ui/order-chime';

function readPreference(key: string) {
  try {
    const stored = localStorage.getItem(key);
    return stored === 'on' || (stored === null && !!pos && !pos.practice);
  } catch {
    return false;
  }
}

function setting(key: string, fallback: number, min: number, max: number) {
  try {
    const value = Number(localStorage.getItem(key) ?? fallback);
    if (Number.isInteger(value) && value >= min && value <= max) return value;
  } catch {
    /* Temporary settings are still available. */
  }
  return fallback;
}

export function useStaffOrderSound(userId: string) {
  const key = 'hotelqr.staff.new-order-sound.' + userId;
  const [preferred, setPreferred] = useState(() => readPreference(key));
  const [tone, setTone] = useState(() => setting(key + '.tone', 0, 0, tones.length - 1));
  const [volume, setVolume] = useState(() => setting(key + '.volume', 65, 5, 100));
  const [temporary, setTemporary] = useState(false);
  function save(field: 'tone' | 'volume', value: number) {
    if (field === 'tone') setTone(value);
    else setVolume(value);
    try {
      localStorage.setItem(key + '.' + field, String(value));
    } catch {
      setTemporary(true);
    }
  }
  const { enabled, failed, start, stop, play } = useOrderChime(
    pos && !pos.practice ? { url: tones[tone].url, volume: volume / 100 } : undefined,
  );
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
      else localStorage.setItem(key, 'off');
    } catch {
      // Staff can still use sounds for this visit with restricted browser storage.
    }
    if (next) void start(true);
    else stop();
  }
  return {
    enabled,
    preferred,
    failed,
    play,
    toggle,
    tone,
    volume,
    temporary,
    save,
    test: () => start(true),
  };
}
