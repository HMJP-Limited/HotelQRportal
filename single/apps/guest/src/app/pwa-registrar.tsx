'use client';

import { useEffect, useState } from 'react';

export function PwaRegistrar() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    setOffline(!navigator.onLine);
    const online = () => setOffline(false);
    const offlineNow = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', offlineNow);
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').then(async (registration) => {
        await navigator.serviceWorker.ready;
        const resources = performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((value) => new URL(value).pathname.startsWith('/_next/static/'));
        registration.active?.postMessage({
          type: 'hotelqr:warm-offline',
          pageUrl: location.href,
          resources,
        });
      });
    }
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offlineNow);
    };
  }, []);
  return offline ? (
    <div className="offline-banner" role="status">
      Offline — showing the last menu saved on this device.
    </div>
  ) : null;
}
