CREATE TABLE "mfa_enrollments" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "secretEnvelope" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfa_enrollments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfa_enrollments_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "mfa_enrollments_userId_key" ON "mfa_enrollments"("userId");
CREATE INDEX "mfa_enrollments_expiresAt_idx" ON "mfa_enrollments"("expiresAt");

ALTER TABLE "staff_refresh_sessions" ADD COLUMN "mfaAt" TIMESTAMP(3);
ALTER TABLE "sso_login_attempts" ADD COLUMN "mfaSatisfiedAt" TIMESTAMP(3);
