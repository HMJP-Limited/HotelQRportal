import { generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { FirebaseSender } from './firebase.js';
import { notifyMobile } from './mobile-push.js';

const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ format: 'pem', type: 'pkcs8' })
  .toString();
const makeSender = () =>
  new FirebaseSender({
    project_id: 'hotel-test',
    client_email: 'test@example.invalid',
    private_key: key,
  });
const data = { event: 'placed', outletId: 'o' };
const auth = () => Response.json({ access_token: 'access', expires_in: 3600 });
afterEach(() => vi.unstubAllGlobals());
it('shares an OAuth exchange and sends only a short-lived scoped Android signal', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(auth()).mockResolvedValue(Response.json({}));
  vi.stubGlobal('fetch', fetch);
  const sender = makeSender();
  expect(await Promise.all(['a', 'b'].map((t) => sender.send(t, data)))).toEqual([
    'accepted',
    'accepted',
  ]);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[0]![0]).toBe('https://oauth2.googleapis.com/token');
  expect(fetch.mock.calls[1]![0]).toBe(
    'https://fcm.googleapis.com/v1/projects/hotel-test/messages:send',
  );
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
    validate_only: false,
    message: {
      token: 'a',
      data,
      android: {
        priority: 'high',
        ttl: '120s',
        restricted_package_name: 'com.hotelqr.staffnative',
      },
    },
  });
});
it('refreshes expired authorization and distinguishes unregistered tokens from project errors', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(auth())
    .mockResolvedValueOnce(
      Response.json({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 }),
    )
    .mockResolvedValueOnce(Response.json({}, { status: 403 }));
  vi.stubGlobal('fetch', fetch);
  const sender = makeSender();
  expect(await sender.send('a', data)).toBe('invalid');
  await expect(sender.send('b', data)).rejects.toThrow('403');
});
it('prunes only stale tokens and attempts other devices even when a delivery fails', async () => {
  const updateMany = vi.fn();
  const db = {
    outlet: { findUnique: async () => ({ propertyId: 'p' }) },
    staffRefreshSession: {
      findMany: async () => Array.from({ length: 10 }, (_, i) => ({ mobilePushToken: 'fcm:' + i })),
      updateMany,
    },
  };
  const send = vi
    .fn()
    .mockResolvedValueOnce('invalid')
    .mockRejectedValueOnce(Error('failed'))
    .mockResolvedValue('accepted');
  await expect(notifyMobile(db as never, 'o', 'ready', undefined, { send })).rejects.toThrow(
    'delivery failed',
  );
  expect(send).toHaveBeenCalledTimes(10);
  expect(updateMany).toHaveBeenCalledWith({
    where: { mobilePushToken: { in: ['fcm:0'] } },
    data: { mobilePushToken: null },
  });
});
