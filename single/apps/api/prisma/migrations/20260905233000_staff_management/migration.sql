ALTER TABLE "users"
  ADD COLUMN "employeeNumber" TEXT,
  ADD COLUMN "jobTitle" TEXT,
  ADD COLUMN "department" TEXT,
  ADD COLUMN "employmentType" TEXT NOT NULL DEFAULT 'employee',
  ADD COLUMN "invitedAt" TIMESTAMP(3),
  ADD COLUMN "activatedAt" TIMESTAMP(3),
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "deactivatedAt" TIMESTAMP(3),
  ADD COLUMN "lastAuthenticatedAt" TIMESTAMP(3),
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "users_propertyId_employeeNumber_key"
  ON "users"("propertyId", "employeeNumber");
CREATE INDEX "users_propertyId_status_idx" ON "users"("propertyId", "status");

CREATE TABLE "staff_credential_tokens" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_credential_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_credential_tokens_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "staff_credential_tokens_tokenHash_key"
  ON "staff_credential_tokens"("tokenHash");
CREATE INDEX "staff_credential_tokens_userId_purpose_expiresAt_idx"
  ON "staff_credential_tokens"("userId", "purpose", "expiresAt");
CREATE INDEX "staff_credential_tokens_expiresAt_consumedAt_revokedAt_idx"
  ON "staff_credential_tokens"("expiresAt", "consumedAt", "revokedAt");
