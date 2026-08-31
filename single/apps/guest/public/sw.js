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
  const target = orderId ? `/orders/${encodeURIComponent(orderId)}` : '/menu';
  event.waitUntil(self.clients.openWindow(target));
});
