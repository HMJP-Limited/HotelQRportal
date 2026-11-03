// Operator maintenance: run with the API stopped and a verified database backup.
// Only encrypted envelopes change; authenticator seeds and credential values remain the same.
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { MfaService } from '../dist/auth/mfa.service.js';
if (!process.env.MFA_ENCRYPTION_KEY) throw new Error('The new MFA_ENCRYPTION_KEY is required');
if (
  !process.env.PREVIOUS_MFA_ENCRYPTION_KEY &&
  process.env.STAFF_ACCESS_ALLOW_LEGACY_MFA_KEY !== 'true'
)
  throw new Error(
    'Provide the previous MFA key, or explicitly allow migration of legacy development envelopes',
  );
const old = new MfaService(
  new ConfigService({
    nodeEnv: 'development',
    mfa: { encryptionKey: process.env.PREVIOUS_MFA_ENCRYPTION_KEY },
  }),
);
const next = new MfaService(
  new ConfigService({
    nodeEnv: 'production',
    mfa: { encryptionKey: process.env.MFA_ENCRYPTION_KEY },
  }),
);
const prisma = new PrismaClient();
// Explicitly reviewed, already unreadable records may be retained unchanged.
// The default remains a full transaction rollback on any decryption failure.
const skipUnreadableUsers = new Set(
  (process.env.STAFF_ACCESS_SKIP_UNREADABLE_USER_IDS ?? '').split(',').filter(Boolean),
);
try {
  const counts = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833014)`;
      const users = await tx.user.findMany({
        where: { mfaSecret: { not: null } },
        select: { id: true, mfaSecret: true },
      });
      const enrollment = await tx.mfaEnrollment.findMany({
        select: { userId: true, secretEnvelope: true },
      });
      const badges = await tx.staffBadge.findMany({
        where: { credentialEncrypted: { not: null } },
        select: { id: true, credentialEncrypted: true },
      });
      const providers = await tx.staffAccessConfig.findMany({
        where: { clientSecretEncrypted: { not: null } },
        select: { propertyId: true, clientSecretEncrypted: true },
      });
      let unreadableUsersRetained = 0;
      for (const row of users) {
        let seed;
        try {
          seed = old.decrypt(row.mfaSecret);
        } catch {
          if (!skipUnreadableUsers.has(row.id))
            throw new Error(
              'An existing MFA record cannot be decrypted; no envelopes were changed',
            );
          unreadableUsersRetained++;
          continue;
        }
        await tx.user.update({
          where: { id: row.id },
          data: { mfaSecret: next.encrypt(seed) },
        });
      }
      for (const row of enrollment)
        await tx.mfaEnrollment.update({
          where: { userId: row.userId },
          data: { secretEnvelope: next.encrypt(old.decrypt(row.secretEnvelope)) },
        });
      for (const row of badges)
        await tx.staffBadge.update({
          where: { id: row.id },
          data: { credentialEncrypted: next.encrypt(old.decrypt(row.credentialEncrypted)) },
        });
      for (const row of providers)
        await tx.staffAccessConfig.update({
          where: { propertyId: row.propertyId },
          data: { clientSecretEncrypted: next.encrypt(old.decrypt(row.clientSecretEncrypted)) },
        });
      return {
        authenticators: users.length - unreadableUsersRetained,
        unreadableUsersRetained,
        pendingEnrollments: enrollment.length,
        cards: badges.length,
        providers: providers.length,
      };
    },
    { timeout: 60_000 },
  );
  console.log(
    'Staff encryption envelopes rotated without changing authenticator seeds:',
    JSON.stringify(counts),
  );
} finally {
  await prisma.$disconnect();
}
