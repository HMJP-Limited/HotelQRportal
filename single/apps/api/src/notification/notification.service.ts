import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { SmsSettingsService } from './sms-settings.service.js';
import { TermiiAdapter } from './termii.adapter.js';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import webpush from 'web-push';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { correlatedPayload } from '../telemetry/correlation.js';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly termii: TermiiAdapter,
    private readonly prisma: PrismaClient,
    private readonly encryption: PhoneEncryptionService,
    config: ConfigService,
    @Optional() private readonly smsSettings?: SmsSettingsService,
  ) {
    const subject = config.get<string>('webPush.subject') ?? '';
    const publicKey = config.get<string>('webPush.publicKey') ?? '';
    const privateKey = config.get<string>('webPush.privateKey') ?? '';
    this.vapidPublicKey = publicKey;
    this.webPushEnabled = Boolean(subject && publicKey && privateKey);
    if (config.get<string>('nodeEnv') === 'production' && !this.webPushEnabled) {
      throw new Error('Complete WEB_PUSH_VAPID_* configuration is required in production');
    }
    if (this.webPushEnabled) webpush.setVapidDetails(subject, publicKey, privateKey);
  }

  private readonly vapidPublicKey: string;
  private readonly webPushEnabled: boolean;

  async sendSmsToGuest(sessionId: string, message: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: {
        consentRecords: {
          where: { scope: 'sms' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
        },
      },
    });

    if (!session || !session.notifyPhoneEnc) {
      return false;
    }

    const smsConsent = session.consentRecords[0];
    if (!smsConsent?.granted || smsConsent.withdrawnAt) return false;
    const phone = this.encryption.decrypt(session.notifyPhoneEnc);

    return this.smsSettings
      ? this.smsSettings.sendForOutlet(session.outletId, phone, message)
      : this.termii.sendSms(phone, message);
  }

  publicKey() {
    return { publicKey: this.vapidPublicKey, enabled: this.webPushEnabled };
  }

  async subscribe(
    sessionId: string,
    input: {
      endpoint: string;
      expirationTime?: number | null;
      keys: { p256dh: string; auth: string };
    },
  ) {
    let endpoint: URL;
    try {
      endpoint = new URL(input.endpoint);
    } catch {
      throw new BadRequestException('Invalid push endpoint');
    }
    if (endpoint.protocol !== 'https:' || !input.keys.p256dh || !input.keys.auth) {
      throw new BadRequestException('Invalid push subscription');
    }
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: {
        guestSessionId: sessionId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        expiresAt: input.expirationTime ? new Date(input.expirationTime) : null,
      },
      update: {
        guestSessionId: sessionId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        expiresAt: input.expirationTime ? new Date(input.expirationTime) : null,
      },
      select: { id: true, createdAt: true },
    });
  }

  async unsubscribe(sessionId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({
      where: { guestSessionId: sessionId, endpoint },
    });
    return { removed: true };
  }

  async sendPushNotification(sessionId: string, payload: Record<string, unknown>) {
    if (!this.webPushEnabled) return { sent: 0, disabled: true };
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: {
        guestSessionId: sessionId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
    let sent = 0;
    for (const subscription of subscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(correlatedPayload(payload)),
          { TTL: 300, urgency: 'high' },
        );
        sent += 1;
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await this.prisma.pushSubscription.delete({ where: { id: subscription.id } });
        } else {
          this.logger.warn(`Web Push delivery deferred for subscription ${subscription.id}`);
        }
      }
    }
    return { sent, disabled: false };
  }
}
