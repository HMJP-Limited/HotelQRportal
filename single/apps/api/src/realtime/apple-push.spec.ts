import { generateKeyPairSync, verify } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { it, vi, expect } from 'vitest';
import { appleSender } from './apple-push.js';
const fake = vi.hoisted(() => ({ connect: vi.fn(), read: vi.fn() }));
vi.mock('node:http2', () => ({ connect: fake.connect }));
vi.mock('node:fs', () => ({ readFileSync: fake.read }));
it('signs APNs requests locally, separates stale tokens from outages and omits ticket details', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  fake.read.mockReturnValue(privateKey.export({ format: 'pem', type: 'pkcs8' }));
  const sender = appleSender({
    HOTELQR_APNS_TEAM: 'A123456789',
    HOTELQR_APNS_KEY: 'K123456789',
    HOTELQR_APNS_P8: '/local/pilot.p8',
    HOTELQR_APNS_SANDBOX: 'true',
  })!;
  const token = 'a'.repeat(64);
  for (const status of [200, 410, 503]) {
    const req = Object.assign(new EventEmitter(), {
      end: vi.fn(() => {
        req.emit('response', { ':status': status });
        req.emit('end');
      }),
    });
    const request = vi.fn((_headers: Record<string, string>) => req);
    fake.connect.mockReturnValueOnce(
      Object.assign(new EventEmitter(), { request, destroy: vi.fn() }),
    );
    const delivery = sender.send(token, { event: 'placed', outletId: 'restaurant' });
    if (status === 503) await expect(delivery).rejects.toThrow('Apple push unavailable');
    else expect(await delivery).toBe(status === 200 ? 'accepted' : 'invalid');
    expect(fake.connect).toHaveBeenCalledWith('https://api.sandbox.push.apple.com');
    const h = request.mock.calls[0]![0];
    expect(h[':path']).toBe('/3/device/' + token);
    const [head, payload, signature] = h.authorization!.slice(7).split('.');
    expect(
      verify(
        'sha256',
        Buffer.from(head + '.' + payload),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature!, 'base64url'),
      ),
    ).toBe(true);
    expect(
      Object.keys(JSON.parse((req.end.mock.calls[0] as unknown as string[])[0]!)).sort(),
    ).toEqual(['aps', 'event', 'outletId']);
  }
});
