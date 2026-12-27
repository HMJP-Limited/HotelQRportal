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
    $queryRaw: async () => [],
    staffRefreshSession: {
      findUnique: async () => ({ mobileDeviceId: 'device', mobileVersion: 'sku-1.0.0' }),
    },
    staffDevice: {
      findUnique: async () => ({
        status: 'approved',
        platform: 'hotel-sku',
        propertyId: '12345678-1234-1234-1234-123456789abc',
        digest: digest('correct'),
        property: { approvedMobileOnly: true },
      }),
    },
  };
  const check = (path: string) => assertMobileDevice(db as never, 'session', 'correct', path);
  await expect(
    check('/api/v1/staff/sku/12345678-1234-1234-1234-123456789abc'),
  ).resolves.toBeUndefined();
  await expect(
    check('/api/v1/staff/sku/12345678-1234-1234-1234-123456789def'),
  ).rejects.toMatchObject({ status: 403 });
  await expect(check('/api/v1/auth/logout')).resolves.toBeUndefined();
  await expect(check('/api/v1/staff/assisted-orders')).rejects.toMatchObject({ status: 403 });
});

it.each([
  ['standard', 'pending', false, true],
  ['standard', 'pending', true, false],
  ['approved', 'pending', false, false],
  ['approved', 'approved', true, true],
  ['disabled', 'approved', false, false],
  ['standard', 'blocked', false, false],
] as const)(
  'checks the Hotel SKU %s policy for a %s device with hotel approval %s',
  async (mode, status, required, allowed) => {
    const propertyId = '12345678-1234-1234-1234-123456789abc';
    const db = {
      $queryRaw: async () => [{ mode }],
      staffRefreshSession: {
        findUnique: async () => ({ mobileDeviceId: 'a', mobilePlatform: 'hotel-sku' }),
      },
      staffDevice: {
        findUnique: async () => ({
          id: 'a',
          platform: 'hotel-sku',
          propertyId,
          status,
          digest: digest('phone'),
          property: { approvedMobileOnly: required },
        }),
      },
    };
    const result = assertMobileDevice(
      db as never,
      'family',
      'phone',
      '/api/v1/staff/sku/' + propertyId,
    );
    if (allowed) await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toMatchObject({ status: 403 });
  },
);
