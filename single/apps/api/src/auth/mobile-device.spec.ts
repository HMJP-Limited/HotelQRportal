import { it, expect } from 'vitest';
import { assertMobileDevice, digest } from './mobile-device.js';
for (const [status, required, cookie, ok] of [
  ['approved', true, 'correct', true],
  ['approved', false, 'different', false],
  ['approved', true, undefined, false],
  ['pending', true, 'correct', false],
  ['pending', false, 'correct', true],
  ['blocked', false, 'correct', false],
] as const)
  it('mobile access ' + [status, required, cookie].join(' '), async () => {
    const db = {
      staffRefreshSession: { findUnique: async () => ({ mobileDeviceId: 'a' }) },
      staffDevice: {
        findUnique: async () => ({
          status,
          digest: digest('correct'),
          property: { approvedMobileOnly: required },
        }),
      },
    };
    const result = assertMobileDevice(db as never, 'session', cookie);
    if (ok) await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toMatchObject({ status: 403 });
  });
