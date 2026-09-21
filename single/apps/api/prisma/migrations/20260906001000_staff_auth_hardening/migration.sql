CREATE TABLE "staff_mfa_recovery_codes" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_mfa_recovery_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_mfa_recovery_codes_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "staff_mfa_recovery_codes_codeHash_key"
  ON "staff_mfa_recovery_codes"("codeHash");
CREATE INDEX "staff_mfa_recovery_codes_userId_consumedAt_idx"
  ON "staff_mfa_recovery_codes"("userId", "consumedAt");

CREATE TABLE "staff_auth_throttles" (
  "principalHash" TEXT NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "staff_auth_throttles_pkey" PRIMARY KEY ("principalHash")
);

CREATE INDEX "staff_auth_throttles_lockedUntil_idx"
  ON "staff_auth_throttles"("lockedUntil");
