import { Injectable, Logger } from '@nestjs/common';
import { TermiiAdapter } from './termii.adapter.js';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly termii: TermiiAdapter,
    private readonly prisma: PrismaClient,
  ) {}

  async sendSmsToGuest(sessionId: string, message: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { consentRecords: true },
    });

    if (!session || !session.notifyPhoneEnc) {
      return false;
    }

    const smsConsent = session.consentRecords.find((c: any) => c.scope === 'sms' && c.granted);
    if (!smsConsent) {
      return false;
    }

    // In a real app, you would decrypt notifyPhoneEnc here
    const phone = session.notifyPhoneEnc;

    return this.termii.sendSms(phone, message);
  }

  async sendPushNotification(sessionId: string, payload: any) {
    // Stub for Web Push dispatch
    this.logger.debug(`Simulating Web Push to session ${sessionId}:`, payload);
    return true;
  }
}
