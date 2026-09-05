import { describe, expect, it } from 'vitest';
import {
  createMobileLoyaltyToken,
  hashMobileLoyaltyToken,
  isMobileLoyaltyToken,
} from './mobile-loyalty-token.js';

describe('mobile loyalty tokens', () => {
  it('creates opaque tokens and only persists stable hashes', () => {
    const first = createMobileLoyaltyToken();
    const second = createMobileLoyaltyToken();
    expect(isMobileLoyaltyToken(first)).toBe(true);
    expect(first).not.toBe(second);
    expect(hashMobileLoyaltyToken(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashMobileLoyaltyToken(first)).not.toContain(first);
  });

  it('rejects malformed bearer values before database lookup', () => {
    expect(isMobileLoyaltyToken('')).toBe(false);
    expect(isMobileLoyaltyToken('mls_short')).toBe(false);
    expect(isMobileLoyaltyToken(`sid_${'a'.repeat(43)}`)).toBe(false);
  });
});
