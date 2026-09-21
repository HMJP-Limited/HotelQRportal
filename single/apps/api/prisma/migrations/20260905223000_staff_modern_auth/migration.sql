CREATE TABLE "staff_passkeys" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "publicKey" BYTEA NOT NULL,
  "counter" BIGINT NOT NULL DEFAULT 0,
  "transports" TEXT[] NOT NULL,
  "deviceType" TEXT NOT NULL,
  "backedUp" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  CONSTRAINT "staff_passkeys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_passkeys_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "staff_passkeys_userId_createdAt_idx"
  ON "staff_passkeys"("userId", "createdAt");

CREATE TABLE "staff_auth_challenges" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "challengeHash" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_auth_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_auth_challenges_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "staff_auth_challenges_challengeHash_key"
  ON "staff_auth_challenges"("challengeHash");
CREATE INDEX "staff_auth_challenges_expiresAt_usedAt_idx"
  ON "staff_auth_challenges"("expiresAt", "usedAt");

CREATE TABLE "staff_badges" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "pinHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "lastUsedAt" TIMESTAMP(3),
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_badges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_badges_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "staff_badges_tokenHash_key" ON "staff_badges"("tokenHash");
CREATE INDEX "staff_badges_userId_revokedAt_idx" ON "staff_badges"("userId", "revokedAt");
CREATE INDEX "staff_badges_expiresAt_idx" ON "staff_badges"("expiresAt");
