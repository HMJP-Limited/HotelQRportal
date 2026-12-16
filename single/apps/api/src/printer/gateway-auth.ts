import { createHash, createHmac } from 'node:crypto';

// Legacy gateways keep their own credentials. Sign only for the operator's pinned URL.
export function gatewayAuth(
  propertyId: string | undefined,
  endpoint: string,
  action: string,
  target: string,
  key: string,
  body: Uint8Array,
): Record<string, string> {
  if (!process.env.HOTELQR_GATEWAY_URL || endpoint !== process.env.HOTELQR_GATEWAY_URL) return {};
  if (!propertyId || propertyId !== process.env.HOTELQR_GATEWAY_PROPERTY_ID)
    throw new Error('Gateway unavailable for this property');
  const secret = process.env.HOTELQR_GATEWAY_SECRET;
  if (!endpoint.startsWith('https://') || !secret || secret.length < 32)
    throw new Error('Invalid gateway configuration');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const content = [
    timestamp,
    action,
    target || 'default',
    key,
    createHash('sha256').update(body).digest('hex'),
  ].join('\n');
  return {
    'x-hotelqr-time': timestamp,
    'x-hotelqr-signature': createHmac('sha256', secret).update(content).digest('hex'),
  };
}
