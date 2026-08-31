import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { NotificationService } from './notification.service.js';

describe('NotificationService consent boundary', () => {
  const termii = { sendSms: vi.fn() };
  const encryption = { decrypt: vi.fn() };
  const prisma = {
    guestSession: { findUnique: vi.fn() },
    pushSubscription: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
      delete: vi.fn(),
    },
  };
  const config = new ConfigService({ webPush: { subject: '', publicKey: '', privateKey: '' } });

  beforeEach(() => vi.clearAllMocks());

  it('decrypts only after the latest SMS consent is active', async () => {
    prisma.guestSession.findUnique.mockResolvedValue({
      notifyPhoneEnc: 'enc:v1:key:ciphertext',
      consentRecords: [{ granted: true, withdrawnAt: null }],
    });
    encryption.decrypt.mockReturnValue('2348012345678');
    termii.sendSms.mockResolvedValue(true);
    const service = new NotificationService(
      termii as never,
      prisma as never,
      encryption as never,
      config,
    );

    await expect(service.sendSmsToGuest('session-1', 'Order confirmed')).resolves.toBe(true);
    expect(encryption.decrypt).toHaveBeenCalledWith('enc:v1:key:ciphertext');
    expect(termii.sendSms).toHaveBeenCalledWith('2348012345678', 'Order confirmed');
    expect(termii.sendSms).not.toHaveBeenCalledWith(
      expect.stringContaining('enc:v1'),
      expect.anything(),
    );
  });

  it('does not decrypt or send after withdrawal', async () => {
    prisma.guestSession.findUnique.mockResolvedValue({
      notifyPhoneEnc: 'enc:v1:key:ciphertext',
      consentRecords: [{ granted: false, withdrawnAt: new Date() }],
    });
    const service = new NotificationService(
      termii as never,
      prisma as never,
      encryption as never,
      config,
    );

    await expect(service.sendSmsToGuest('session-1', 'Order confirmed')).resolves.toBe(false);
    expect(encryption.decrypt).not.toHaveBeenCalled();
    expect(termii.sendSms).not.toHaveBeenCalled();
  });

  it('reports Web Push as disabled without VAPID credentials', async () => {
    const service = new NotificationService(
      termii as never,
      prisma as never,
      encryption as never,
      config,
    );
    expect(service.publicKey()).toEqual({ publicKey: '', enabled: false });
    await expect(service.sendPushNotification('session-1', { type: 'test' })).resolves.toEqual({
      sent: 0,
      disabled: true,
    });
  });
});
