// Dedicated capture page only. Never cache sessions, API calls or user responses.
const key = 'ladylynx-station-v1';
const path = '/attendance/index.html';
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const page = await fetch(path, { cache: 'no-store', credentials: 'omit' });
      if (!page.ok) throw Error('Station unavailable');
      const html = await page.clone().text();
      if (!html.includes('id="station"')) throw Error('Unexpected page');
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g)].map(
        (m) => m[1],
      );
      if (!assets.length) throw Error('Missing bundle');
      const cache = await caches.open(key);
      await cache.addAll([...new Set(assets)]);
      await cache.put(path, page);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== location.origin ||
    e.request.method !== 'GET' ||
    !(u.pathname === path || u.pathname.startsWith('/assets/'))
  )
    return;
  e.respondWith(caches.open(key).then(async (c) => (await c.match(e.request)) || fetch(e.request)));
});
