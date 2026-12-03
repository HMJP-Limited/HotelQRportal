const ordering =
  /^(?:cart(?:\/.*)?|orders(?:\/.*)?|payments\/intent|session\/(?:preferences|language|currency)|consent(?:\/.*)?|notifications(?:\/.*)?)$/;
export function allowedGuestPath(path: string, method: string) {
  if (['telemetry/order-journey', 'service/requests', 'reservations/handoff'].includes(path))
    return method === 'POST';
  return ordering.test(path);
}
