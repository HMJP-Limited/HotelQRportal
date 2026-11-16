ALTER TABLE "properties" ADD COLUMN "allergensEnabled" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "sms_channel_configs" (
 "propertyId" TEXT PRIMARY KEY REFERENCES "properties"("id") ON DELETE CASCADE,
 "provider" TEXT NOT NULL DEFAULT 'termii', "enabled" BOOLEAN NOT NULL DEFAULT false,
 "configs" JSONB NOT NULL, "credentialsEnc" JSONB NOT NULL, "revision" INTEGER NOT NULL DEFAULT 0,
 "testedRevision" INTEGER, "testedAt" TIMESTAMP(3), "verificationHash" TEXT,
 "verificationActorId" TEXT, "verificationExpiresAt" TIMESTAMP(3), "verificationAttempts" INTEGER NOT NULL DEFAULT 0,
 "testSentAt" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "sms_provider_check" CHECK ("provider" IN ('termii','twilio','africastalking')),
 CONSTRAINT "sms_revision_check" CHECK ("revision" >= 0 AND "verificationAttempts" >= 0)
);
