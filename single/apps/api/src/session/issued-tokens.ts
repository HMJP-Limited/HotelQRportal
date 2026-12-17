import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Pin individual printed cards across a signing-key rotation. No previous
 * signing key is accepted. Guest sessions have a separate, expiring pin.
 * Callers still check the live card, session, outlet and authorization.
 */
export function issuedTokens(text: string) {
  const expiry = new Map<string, number>();
  for (const row of text.split('\n').filter(Boolean)) {
    const [digest, until, ...rest] = row.split(' ');
    if (!/^[a-f0-9]{64}$/.test(digest) || !/^\d{1,15}$/.test(until) || rest.length)
      throw new Error('Invalid issued token fingerprint');
    expiry.set(digest, Number(until));
  }
  return (value: string, type: 'card' | 'session') => {
    const until = expiry.get(createHash('sha256').update(value).digest('hex'));
    return type === 'card' ? until === 0 : until !== undefined && until > Date.now();
  };
}

const path = process.env.HOTELQR_ISSUED_TOKEN_FILE;
export const previouslyIssued = issuedTokens(path ? readFileSync(path, 'utf8') : '');
