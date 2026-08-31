import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class ConsentService {
  constructor(private readonly prisma: PrismaClient) {}

  async getConsentState(sessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { consentRecords: true },
    });

    if (!session) {
      throw new NotFoundException('Session not found');
    }

    return session.consentRecords;
  }

  async updateConsent(
    sessionId: string,
    data: { scope: string; granted: boolean; version: string; phone?: string },
  ) {
    const session = await this.prisma.guestSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Session not found');

    const record = await this.prisma.consentRecord.upsert({
      where: {
        guestSessionId_scope: { guestSessionId: sessionId, scope: data.scope },
      },
      update: {
        granted: data.granted,
        version: data.version,
        withdrawnAt: data.granted ? null : new Date(),
      },
      create: {
        guestSessionId: sessionId,
        scope: data.scope,
        granted: data.granted,
        version: data.version,
      },
    });

    if (data.scope === 'sms' && data.granted && data.phone) {
      await this.prisma.guestSession.update({
        where: { id: sessionId },
        data: { notifyPhoneEnc: data.phone }, // Normally encrypted
      });
    }

    return record;
  }

  async withdrawConsent(sessionId: string, scope: string) {
    const record = await this.prisma.consentRecord.update({
      where: {
        guestSessionId_scope: { guestSessionId: sessionId, scope },
      },
      data: {
        granted: false,
        withdrawnAt: new Date(),
      },
    });

    if (scope === 'sms') {
      await this.prisma.guestSession.update({
        where: { id: sessionId },
        data: { notifyPhoneEnc: null },
      });
    }

    return record;
  }
}
