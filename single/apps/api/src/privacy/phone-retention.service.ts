import { Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PhoneRetentionService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Purge a locked batch so multiple workers can run safely without emitting
   * duplicate retention decisions for the same guest session.
   */
  purgeExpiredPhones(at = new Date(), limit = 500) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 5_000) {
      throw new RangeError('Retention batch size must be between 1 and 5000');
    }
    return this.prisma.$transaction(async (tx) => {
      const sessions = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "guest_sessions"
        WHERE "notifyPhoneEnc" IS NOT NULL
          AND "notifyPhonePurgeAt" IS NOT NULL
          AND "notifyPhonePurgeAt" <= ${at}
        ORDER BY "notifyPhonePurgeAt" ASC, "id" ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `);
      if (sessions.length === 0) return 0;

      const sessionIds = sessions.map((session) => session.id);
      await tx.consentRecord.updateMany({
        where: {
          guestSessionId: { in: sessionIds },
          scope: 'sms',
          withdrawnAt: null,
        },
        data: { withdrawnAt: at },
      });
      await tx.consentRecord.createMany({
        data: sessionIds.map((guestSessionId) => ({
          guestSessionId,
          scope: 'sms',
          granted: false,
          version: 'retention-expiry-v1',
          withdrawnAt: at,
        })),
      });
      const purged = await tx.guestSession.updateMany({
        where: {
          id: { in: sessionIds },
          notifyPhoneEnc: { not: null },
          notifyPhonePurgeAt: { lte: at },
        },
        data: { notifyPhoneEnc: null, notifyPhonePurgeAt: null },
      });
      return purged.count;
    });
  }
}
