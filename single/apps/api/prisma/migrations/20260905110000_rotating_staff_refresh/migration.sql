CREATE TABLE "staff_refresh_sessions" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "familyId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "rotatedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_refresh_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_refresh_sessions_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "staff_refresh_sessions_tokenHash_key" ON "staff_refresh_sessions"("tokenHash");
CREATE INDEX "staff_refresh_sessions_userId_expiresAt_idx" ON "staff_refresh_sessions"("userId", "expiresAt");
CREATE INDEX "staff_refresh_sessions_familyId_revokedAt_idx" ON "staff_refresh_sessions"("familyId", "revokedAt");
