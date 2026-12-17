import { describe, expect, it } from 'vitest';
import { issuedTokens } from './issued-tokens.js';
import { hashQrToken } from './qr-token.js';

describe('issued tokens across signing-key rotation', () => {
  it('pins only exact issued values, with separate, expiring session access', () => {
    const pinned = issuedTokens(
      [
        hashQrToken('printed') + ' 0',
        hashQrToken('existing') + ' ' + (Date.now() + 60000),
        hashQrToken('expired') + ' 1',
      ].join('\n'),
    );
    expect(pinned('printed', 'card')).toBe(true);
    expect(pinned('printed', 'session')).toBe(false);
    expect(pinned('printed!', 'card')).toBe(false);
    expect(pinned('existing', 'session')).toBe(true);
    expect(pinned('existing', 'card')).toBe(false);
    expect(pinned('expired', 'session')).toBe(false);
    expect(() => issuedTokens('not a digest')).toThrow();
  });
});
