export const privateLogPaths = [
  'req.headers.authorization',
  'req.headers["svix-signature"]',
  'req.headers["x-hotelqr-report-signature"]',
  'req.headers.cookie',
  'req.headers["x-step-up-token"]',
  'req.headers["x-guest-session"]',
  'req.headers["x-hotelqr-dispatch"]',
  'req.body',
  'res.body',
  'res.headers["set-cookie"]',
  'res.headers.location',
];

/** Keep diagnostic context without logging staff searches, OAuth codes or credentials. */
export function privateRequestSerializer(request: Record<string, unknown>) {
  return {
    id: request.id,
    method: request.method,
    url: String(request.url ?? '').split('?')[0],
    headers: request.headers,
    remoteAddress: request.remoteAddress,
    remotePort: request.remotePort,
  };
}
