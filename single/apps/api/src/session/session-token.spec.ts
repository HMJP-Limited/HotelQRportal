import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signGuestSessionToken, verifyGuestSessionToken } from './session-token.js';

describe('NFR-SEC-003 signed guest session bearer', () => {
  it('round-trips a session ID and rejects tampering', () => {
    const id = randomUUID();
    const secret = 'test-session-secret-with-more-than-32-characters';
    const token = signGuestSessionToken(id, secret);
    expect(verifyGuestSessionToken(token, secret)).toBe(id);
    expect(verifyGuestSessionToken(`${token}x`, secret)).toBeNull();
    expect(verifyGuestSessionToken(id, secret)).toBeNull();
  });
});
