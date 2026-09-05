import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { ConsentScope, UpdateConsent } from '@hotelqr/contracts';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { RetentionPolicyService } from '../privacy/retention-policy.service.js';

@Injectable()
export class ConsentService {
  private readonly retentionDays: number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly encryption: PhoneEncryptionService,
    config: ConfigService,
    @Optional() private readonly retentionPolicy?: RetentionPolicyService,
  ) {
    this.retentionDays = config.get<number>('guestPhoneRetentionDays') ?? 30;
    if (
      !Number.isInteger(this.retentionDays) ||
      this.retentionDays < 1 ||
      this.retentionDays > 365
    ) {
      throw new Error('GUEST_PHONE_RETENTION_DAYS must be an integer between 1 and 365');
    }
  }

  /** Return only the latest state per scope; never return encrypted phone data. */
  async getConsentState(sessionId: string) {
    await this.requireSession(sessionId);
    const records = await this.prisma.consentRecord.findMany({
      where: { guestSessionId: sessionId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const latest = new Map<string, (typeof records)[number]>();
    for (const record of records) if (!latest.has(record.scope)) latest.set(record.scope, record);
    return [...latest.values()].map((record) => ({
      id: record.id,
      scope: record.scope,
      granted: record.granted && !record.withdrawnAt,
      version: record.version,
      createdAt: record.createdAt,
      withdrawnAt: record.withdrawnAt,
    }));
  }

  /** Append a versioned consent decision and atomically update the purpose-bound phone. */
  async updateConsent(sessionId: string, data: UpdateConsent) {
    const session = await this.requireSession(sessionId);
    const latest = await this.prisma.consentRecord.findFirst({
      where: { guestSessionId: sessionId, scope: data.scope },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const sameDecision =
      latest?.version === data.version &&
      latest.granted === data.granted &&
      Boolean(latest.withdrawnAt) === !data.granted;
    if (sameDecision) {
      if (data.scope !== 'sms' || !data.granted) return this.publicRecord(latest);
      if (
        data.phone &&
        session.notifyPhoneEnc &&
        this.encryption.isEnvelope(session.notifyPhoneEnc) &&
        this.encryption.decrypt(session.notifyPhoneEnc) === data.phone
      ) {
        return this.publicRecord(latest);
      }
    }
    const now = new Date();
    const retentionDays = await this.guestContactRetentionDays(sessionId);
    const purgeAt = new Date(now.getTime() + retentionDays * 86_400_000);

    const record = await this.prisma.$transaction(async (tx) => {
      await tx.consentRecord.updateMany({
        where: { guestSessionId: sessionId, scope: data.scope, withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      const created = await tx.consentRecord.create({
        data: {
          guestSessionId: sessionId,
          scope: data.scope,
          granted: data.granted,
          version: data.version,
          withdrawnAt: data.granted ? null : now,
        },
      });

      if (data.scope === 'sms') {
        await tx.guestSession.update({
          where: { id: sessionId },
          data:
            data.granted && data.phone
              ? {
                  notifyPhoneEnc: this.encryption.encrypt(data.phone),
                  notifyPhonePurgeAt: purgeAt,
                }
              : { notifyPhoneEnc: null, notifyPhonePurgeAt: null },
        });
      }
      return created;
    });

    return this.publicRecord(record);
  }

  async withdrawConsent(sessionId: string, scope: ConsentScope) {
    await this.requireSession(sessionId);
    const latest = await this.prisma.consentRecord.findFirst({
      where: { guestSessionId: sessionId, scope },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return this.updateConsent(sessionId, {
      scope,
      granted: false,
      version: latest?.version ?? 'withdrawal-v1',
    });
  }

  /** Used by order placement so consent and encryption follow one implementation. */
  grantSmsConsent(sessionId: string, phone: string, version: string) {
    return this.updateConsent(sessionId, {
      scope: 'sms',
      granted: true,
      version,
      phone,
    });
  }

  async schedulePhonePurge(sessionId: string, completedAt: Date) {
    const retentionDays = await this.guestContactRetentionDays(sessionId);
    const purgeAt = new Date(completedAt.getTime() + retentionDays * 86_400_000);
    await this.prisma.guestSession.updateMany({
      where: { id: sessionId, notifyPhoneEnc: { not: null } },
      data: { notifyPhonePurgeAt: purgeAt },
    });
  }

  private async guestContactRetentionDays(sessionId: string) {
    if (!this.retentionPolicy) return this.retentionDays;
    return (await this.retentionPolicy.forGuestSession(sessionId)).guestContactDays;
  }

  private async requireSession(sessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      select: { id: true, notifyPhoneEnc: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  private publicRecord(record: {
    id: string;
    scope: string;
    granted: boolean;
    version: string;
    createdAt: Date;
    withdrawnAt: Date | null;
  }) {
    return {
      id: record.id,
      scope: record.scope,
      granted: record.granted && !record.withdrawnAt,
      version: record.version,
      createdAt: record.createdAt,
      withdrawnAt: record.withdrawnAt,
    };
  }
}
