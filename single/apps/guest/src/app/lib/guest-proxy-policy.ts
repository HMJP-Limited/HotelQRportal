const ordering =
  /^(?:cart(?:\/.*)?|orders(?:\/.*)?|payments\/intent|session\/(?:preferences|language|currency)|consent(?:\/.*)?|notifications(?:\/.*)?)$/;
export function allowedGuestPath(path: string, method: string) {
  if (path === 'payments/direct') return method === 'GET';
  if (/^payments\/direct\/[0-9a-f-]{36}$/i.test(path)) return method === 'GET' || method === 'POST';
  if (method === 'PUT') return path === 'cart/promotion';
  if (path === 'service/requests' && method === 'GET') return true;
  if (path === 'service/catalogue') return method === 'GET';
  if (
    [
      'service/cart',
      'service/received',
      'telemetry/order-journey',
      'service/requests',
      'reservations/handoff',
    ].includes(path)
  )
    return method === 'POST';
  return ordering.test(path);
}
