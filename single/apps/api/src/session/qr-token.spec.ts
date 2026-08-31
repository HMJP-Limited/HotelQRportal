import { describe, expect, it } from 'vitest';
import { createQrToken, hashQrToken } from './qr-token.js';

describe('FR-GS-001 QR token handling', () => {
  it('generates opaque tokens and stores only deterministic hashes', () => {
    const token = createQrToken();
    const hash = hashQrToken(token);

    expect(token).not.toBe(hash);
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashQrToken(token)).toBe(hash);
  });
});
