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

it('restricts a Hotel SKU device session to the SKU API and session maintenance', async () => {
  const db = {
    staffRefreshSession: {
      findUnique: async () => ({ mobileDeviceId: 'device', mobileVersion: 'sku-1.0.0' }),
    },
    staffDevice: {
      findUnique: async () => ({
        status: 'approved',
        platform: 'android',
        digest: digest('correct'),
        property: { approvedMobileOnly: true },
      }),
    },
  };
  const check = (path: string) => assertMobileDevice(db as never, 'session', 'correct', path);
  await expect(
    check('/api/v1/staff/sku/12345678-1234-1234-1234-123456789abc'),
  ).resolves.toBeUndefined();
  await expect(check('/api/v1/auth/logout')).resolves.toBeUndefined();
  await expect(check('/api/v1/staff/assisted-orders')).rejects.toMatchObject({ status: 403 });
});
