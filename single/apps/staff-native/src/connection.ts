import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as Network from 'expo-network';
import { origin } from './client';
import { verifiedStatus } from './release';
type Status = 'checking' | 'online' | 'offline' | 'unavailable';
export function useConnection() {
  const network = Network.useNetworkState();
  const reachable = network.isConnected !== false && network.isInternetReachable !== false;
  const [result, set] = useState<{ status: Status; settings?: Record<string, unknown> }>({
    status: 'checking',
  });
  const [attempt, start] = useState(0);
  useEffect(() => {
    let disposed = false,
      running = false;
    let timer: ReturnType<typeof setTimeout>;
    let current: AbortController | undefined;
    const check = async () => {
      if (disposed || running) return;
      clearTimeout(timer);
      if (!reachable) {
        set({ status: 'offline' });
        return;
      }
      running = true;
      const controller = new AbortController();
      current = controller;
      const timeout = setTimeout(() => controller.abort(), 6500);
      let ok = false;
      try {
        const response = await fetch(origin + '/api/v1/auth/sso/status', {
          signal: controller.signal,
          credentials: 'omit',
          cache: 'no-store',
          headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        });
        if (
          !response.ok ||
          !response.headers.get('content-type')?.includes('application/json') ||
          (response.url && !response.url.startsWith(origin + '/'))
        )
          throw Error();
        const settings = await response.json();
        if (!verifiedStatus(settings)) throw Error();
        ok = true;
        if (!disposed) set({ status: 'online', settings });
      } catch {
        if (!disposed) set({ status: 'unavailable' });
      } finally {
        clearTimeout(timeout);
        running = false;
        if (!disposed) timer = setTimeout(check, ok ? 30000 : 5000);
      }
    };
    const wake = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    void check();
    return () => {
      disposed = true;
      clearTimeout(timer);
      current?.abort();
      wake.remove();
    };
  }, [reachable, attempt]);
  const status = reachable ? result.status : 'offline';
  const label = {
    offline: 'No network connection',
    unavailable: 'Hotel service unavailable',
    checking: 'Checking hotel connection',
    online: 'Online',
  }[status];
  return { status, label, settings: result.settings, retry: () => start((n) => n + 1) };
}
