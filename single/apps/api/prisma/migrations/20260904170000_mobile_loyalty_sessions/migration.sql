ALTER TABLE "properties" ADD COLUMN "mobileCode" TEXT;

CREATE UNIQUE INDEX "properties_mobileCode_key" ON "properties"("mobileCode");

CREATE TABLE "mobile_loyalty_sessions" (
  "id" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mobile_loyalty_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mobile_loyalty_sessions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "loyalty_accounts"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "mobile_loyalty_sessions_tokenHash_key" ON "mobile_loyalty_sessions"("tokenHash");
CREATE INDEX "mobile_loyalty_sessions_accountId_expiresAt_idx" ON "mobile_loyalty_sessions"("accountId", "expiresAt");
