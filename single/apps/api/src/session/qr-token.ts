import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { previouslyIssued } from './issued-tokens.js';

export function createQrToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Stable opaque identifier printed on the physical card. */
export function createQrPublicRef(): string {
  return randomBytes(18).toString('base64url');
}

export function hashQrToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Produce the versioned signed value carried by `/r/{ref}`. The opaque public
 * reference remains stable across server-side resolution-record rotations.
 */
export function signQrPublicRef(publicRef: string, secret: string): string {
  const signature = createHmac('sha256', secret).update(`v1.${publicRef}`).digest('base64url');
  return `v1.${publicRef}.${signature}`;
}

/** Verify a printed QR value and return its stable public reference. */
export function verifyQrPublicRef(value: string, secret: string): string | null {
  const [version, publicRef, suppliedSignature, ...extra] = value.split('.');
  if (version !== 'v1' || !publicRef || !suppliedSignature || extra.length > 0) return null;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(publicRef)) return null;

  if (previouslyIssued(value, 'card')) return publicRef;
  const expectedSignature = createHmac('sha256', secret)
    .update(`v1.${publicRef}`)
    .digest('base64url');
  const supplied = Buffer.from(suppliedSignature, 'base64url');
  const expected = Buffer.from(expectedSignature, 'base64url');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  return publicRef;
}
