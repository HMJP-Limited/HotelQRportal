const VERSION = 'hotelqr-v2';
const STATIC_CACHE = `${VERSION}-static`;
const MENU_CACHE = `${VERSION}-menu`;
const OFFLINE_MENU_KEY = '/__hotelqr_offline_menu__';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(['/offline.html', '/manifest.json'])),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key)),
          ),
        ),
      self.clients.claim(),
    ]),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && url.pathname.startsWith('/r/')) {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok || response.type === 'opaqueredirect') await caches.delete(MENU_CACHE);
          return response;
        })
        .catch(() => caches.match('/offline.html')),
    );
    return;
  }
  if (request.mode === 'navigate' && url.pathname === '/menu') {
    event.respondWith(menuNavigation(request));
    return;
  }
  if (url.pathname.startsWith('/_next/static/') || url.pathname === '/manifest.json') {
    event.respondWith(cacheFirst(request));
  }
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'hotelqr:warm-offline') return;
  event.waitUntil(warmOffline(event.data));
});

async function warmOffline(data) {
  const resources = Array.isArray(data.resources) ? data.resources : [];
  const staticCache = await caches.open(STATIC_CACHE);
  await Promise.allSettled(
    resources.map((value) => {
      const url = new URL(value, self.location.origin);
      return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/')
        ? staticCache.add(url.href)
        : Promise.resolve();
    }),
  );
  const pageUrl = new URL(String(data.pageUrl || '/'), self.location.origin);
  if (pageUrl.origin !== self.location.origin || pageUrl.pathname !== '/menu') return;
  const response = await fetch(pageUrl.href, { credentials: 'include' });
  if (!response.ok || !(response.headers.get('content-type') || '').includes('text/html')) return;
  const menuCache = await caches.open(MENU_CACHE);
  await Promise.all([
    menuCache.put(pageUrl.href, response.clone()),
    menuCache.put(OFFLINE_MENU_KEY, response.clone()),
  ]);
}

async function menuNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
      const cache = await caches.open(MENU_CACHE);
      await Promise.all([
        cache.put(request, response.clone()),
        cache.put(OFFLINE_MENU_KEY, response.clone()),
      ]);
    }
    return response;
  } catch {
    const cache = await caches.open(MENU_CACHE);
    return (
      (await cache.match(request)) ||
      (await cache.match(OFFLINE_MENU_KEY)) ||
      (await caches.match('/offline.html'))
    );
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(STATIC_CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || 'HotelQR order update', {
      body: data.body || 'Your order has an update.',
      data: { orderId: data.orderId },
      tag: data.orderId ? `order-${data.orderId}-${data.type || 'update'}` : 'hotelqr-update',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const orderId = event.notification.data && event.notification.data.orderId;
  event.waitUntil(
    self.clients.openWindow(orderId ? `/orders/${encodeURIComponent(orderId)}` : '/menu'),
  );
});
