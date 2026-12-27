import { afterEach, expect, it, vi } from 'vitest';
import { CollectionGateway } from './collection-gateway.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('sends credentials only to the provider origin with redirects disabled', async () => {
  const request = vi
    .fn()
    .mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: true, data: [] }) });
  vi.stubGlobal('fetch', request);
  const gateway = new CollectionGateway({ secretKey: 'test-provider-key' });
  for (const path of [
    'bank?country=nigeria&perPage=100',
    'transaction/verify/abc%2F123',
    'customer/CUS_1',
  ]) {
    await gateway.call(path);
    expect(request).toHaveBeenLastCalledWith(
      'https://api.paystack.co/' + path,
      expect.objectContaining({ redirect: 'error' }),
    );
  }
  for (const path of ['//example.invalid', '/bank', 'bank#fragment', 'bank\\other']) {
    await expect(gateway.call(path)).rejects.toThrow('Paystack did not confirm');
  }
  expect(request).toHaveBeenCalledTimes(3);
});
