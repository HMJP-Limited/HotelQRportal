import { createHmac } from 'node:crypto';

/**
 * One-way lookup for authentication metadata that may contain enumerable values
 * such as an email address or a short recovery code. HMAC prevents an exported
 * database from being used to build an offline lookup table.
 */
export function authLookupDigest(value: string) {
  const secret =
    process.env.AUTH_LOOKUP_SECRET ?? process.env.SESSION_SIGNING_SECRET ?? process.env.JWT_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SIGNING_SECRET must be configured in production');
  }
  // This function never receives a password. The values are an email-based
  // throttle key or a random MFA recovery code; keyed HMAC is intentional so
  // lookups remain indexed while an exported database cannot be enumerated.
  return createHmac('sha256', secret ?? 'hotelqr-development-auth-lookup-key')
    .update(value) // lgtm[js/insufficient-password-hash]
    .digest('hex');
}
