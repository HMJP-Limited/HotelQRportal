import { webcrypto } from 'node:crypto';

/**
 * One-way lookup for authentication metadata that may contain enumerable values
 * such as an email address or a short recovery code. HMAC prevents an exported
 * database from being used to build an offline lookup table.
 */
export async function authLookupDigest(value: string) {
  const secret =
    process.env.AUTH_LOOKUP_SECRET ?? process.env.SESSION_SIGNING_SECRET ?? process.env.JWT_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SIGNING_SECRET must be configured in production');
  }
  // Keep the indexed HMAC format and use a non-exportable, sign-only key.
  // Profile PINs use the result as a peppered input to salted scrypt.
  const key = await webcrypto.subtle.importKey(
    'raw',
    Buffer.from(secret ?? 'hotelqr-development-auth-lookup-key'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return Buffer.from(await webcrypto.subtle.sign('HMAC', key, Buffer.from(value))).toString('hex');
}
