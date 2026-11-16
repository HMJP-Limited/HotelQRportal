import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createECDH, randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import webpush from 'web-push';
import { NotificationService } from './notification.service.js';
import { postSafeWebhook } from '../webhook/webhook-security.js';
vi.mock('../webhook/webhook-security.js', () => ({ postSafeWebhook: vi.fn() }));
const vapid = webpush.generateVAPIDKeys(),
  ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const subscription = {
  id: 'subscription',
  guestSessionId: 'session',
  endpoint: 'https://push.example.test/message',
  p256dh: ecdh.getPublicKey().toString('base64url'),
  auth: randomBytes(16).toString('base64url'),
  expiresAt: null,
};
const db = {
  pushSubscription: { findUnique: vi.fn(async () => subscription), deleteMany: vi.fn() },
};
const service = new NotificationService(
  {} as any,
  db as any,
  {} as any,
  new ConfigService({ webPush: { subject: 'mailto:hotel@example.test', ...vapid } }),
);
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());
describe('durable browser push transport', () => {
  it('encrypts binary content and sends through the address-pinned HTTPS transport', async () => {
    vi.mocked(postSafeWebhook).mockResolvedValue(201);
    expect(
      await service.sendPushSubscription('subscription', {
        title: 'Order ready',
        body: 'Your order',
        tag: 'unique-delivery',
      }),
    ).toEqual({ status: 'accepted', provider: 'web_push' });
    const args = vi.mocked(postSafeWebhook).mock.calls[0];
    expect(Buffer.isBuffer(args[1])).toBe(true);
    expect(args[1].toString()).not.toContain('Your order');
    expect(args[2]).toMatchObject({ 'Content-Encoding': 'aes128gcm' });
  });
  it.each([404, 410])('removes expired subscription on provider HTTP %i', async (code) => {
    vi.mocked(postSafeWebhook).mockResolvedValue(code);
    expect((await service.sendPushSubscription('subscription', {})).status).toBe('skipped');
    expect(db.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: 'subscription' } });
  });
  it.each([
    [429, 'queued'],
    [500, 'unknown'],
    [403, 'failed'],
  ])('classifies HTTP %i without unsafe automatic duplication', async (code, status) => {
    vi.mocked(postSafeWebhook).mockResolvedValue(code as number);
    expect((await service.sendPushSubscription('subscription', {})).status).toBe(status);
  });
  it('does not treat a lost acknowledgement as a definitive failure', async () => {
    vi.mocked(postSafeWebhook).mockRejectedValue(Error('timeout'));
    expect((await service.sendPushSubscription('subscription', {})).status).toBe('unknown');
  });
});
