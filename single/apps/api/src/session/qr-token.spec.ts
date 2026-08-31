import { describe, expect, it } from 'vitest';
import {
  createQrPublicRef,
  createQrToken,
  hashQrToken,
  signQrPublicRef,
  verifyQrPublicRef,
} from './qr-token.js';

describe('FR-GS-001 QR token handling', () => {
  it('generates opaque tokens and stores only deterministic hashes', () => {
    const token = createQrToken();
    const hash = hashQrToken(token);

    expect(token).not.toBe(hash);
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashQrToken(token)).toBe(hash);
  });

  it('signs a stable opaque reference and rejects tampering', () => {
    const secret = 'test-only-qr-signing-secret-that-is-long-enough';
    const publicRef = createQrPublicRef();
    const signed = signQrPublicRef(publicRef, secret);

    expect(verifyQrPublicRef(signed, secret)).toBe(publicRef);
    expect(verifyQrPublicRef(`${signed}x`, secret)).toBeNull();
    expect(signed).not.toContain('room');
    expect(signed).not.toContain('table');
  });
});
