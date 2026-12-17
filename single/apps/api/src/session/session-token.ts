import { createHmac, timingSafeEqual } from 'node:crypto';
import { previouslyIssued } from './issued-tokens.js';

export function signGuestSessionToken(sessionId: string, secret: string) {
  const signature = createHmac('sha256', secret).update(`sid.v1.${sessionId}`).digest('base64url');
  return `sid.v1.${sessionId}.${signature}`;
}

export function verifyGuestSessionToken(value: string, secret: string): string | null {
  const [prefix, version, sessionId, suppliedSignature, ...extra] = value.split('.');
  if (
    prefix !== 'sid' ||
    version !== 'v1' ||
    !sessionId ||
    !suppliedSignature ||
    extra.length > 0 ||
    !/^[0-9a-f-]{36}$/i.test(sessionId)
  ) {
    return null;
  }
  if (previouslyIssued(value, 'session')) return sessionId;
  const expectedSignature = createHmac('sha256', secret)
    .update(`sid.v1.${sessionId}`)
    .digest('base64url');
  const supplied = Buffer.from(suppliedSignature, 'base64url');
  const expected = Buffer.from(expectedSignature, 'base64url');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  return sessionId;
}
