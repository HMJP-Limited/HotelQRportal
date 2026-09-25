import { describe, expect, it } from 'vitest';
import { createRequestId } from './request-id';

describe('createRequestId', () => {
  it('uses randomUUID when the secure-context API is available', () => {
    const id = 'c0ffee00-1234-4abc-8def-0123456789ab';
    const cryptoApi = { randomUUID: () => id } as unknown as Crypto;
    expect(createRequestId(cryptoApi)).toBe(id);
  });

  it('creates an RFC 4122 v4 ID on named internal HTTP origins', () => {
    const cryptoApi = {
      getRandomValues: (target: Uint8Array) => {
        target.set(Array.from({ length: 16 }, (_, index) => index));
        return target;
      },
    } as unknown as Crypto;
    expect(createRequestId(cryptoApi)).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
  });
});
