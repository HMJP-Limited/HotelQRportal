-- Only the root session carries mobile metadata. Standard session rotation,
-- expiry and revocation also control push eligibility.
ALTER TABLE "staff_refresh_sessions"
  ADD COLUMN "mobilePlatform" TEXT,
  ADD COLUMN "mobileVersion" TEXT,
  ADD COLUMN "mobilePushToken" TEXT,
  ADD COLUMN "mobileSeenAt" TIMESTAMP(3);
CREATE INDEX "staff_mobile_push_active" ON "staff_refresh_sessions" ("idleUntil")
  WHERE "mobilePushToken" IS NOT NULL AND "revokedAt" IS NULL;
