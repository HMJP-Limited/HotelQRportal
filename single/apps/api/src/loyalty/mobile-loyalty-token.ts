import { createHash, randomBytes } from 'node:crypto';

const TOKEN_PREFIX = 'mls_';

export function createMobileLoyaltyToken() {
  return `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

export function isMobileLoyaltyToken(value: string) {
  return /^mls_[A-Za-z0-9_-]{43}$/.test(value);
}

export function hashMobileLoyaltyToken(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
