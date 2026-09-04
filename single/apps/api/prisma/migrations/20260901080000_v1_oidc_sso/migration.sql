ALTER TABLE "users" ADD COLUMN "ssoIssuer" TEXT;

CREATE UNIQUE INDEX "users_ssoIssuer_ssoSubject_key"
  ON "users"("ssoIssuer", "ssoSubject");

CREATE TABLE "sso_login_attempts" (
  "id" TEXT NOT NULL,
  "stateHash" TEXT NOT NULL,
  "codeVerifier" TEXT NOT NULL,
  "exchangeCodeHash" TEXT,
  "userId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sso_login_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sso_login_attempts_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "sso_login_attempts_stateHash_key" ON "sso_login_attempts"("stateHash");
CREATE UNIQUE INDEX "sso_login_attempts_exchangeCodeHash_key"
  ON "sso_login_attempts"("exchangeCodeHash");
CREATE INDEX "sso_login_attempts_expiresAt_idx" ON "sso_login_attempts"("expiresAt");
