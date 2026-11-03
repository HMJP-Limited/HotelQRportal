ALTER TABLE "users" ADD COLUMN "photoDataUrl" TEXT;
ALTER TABLE "staff_badges" ADD COLUMN "credentialEncrypted" TEXT,
ADD COLUMN "design" TEXT NOT NULL DEFAULT 'signature_evergreen',
ADD COLUMN "orientation" TEXT NOT NULL DEFAULT 'portrait',
ADD COLUMN "revokedReason" TEXT,
ADD COLUMN "pinChangedAt" TIMESTAMP(3);
ALTER TABLE "sso_login_attempts" ADD COLUMN "nonceHash" TEXT,
ADD COLUMN "browserHash" TEXT, ADD COLUMN "providerVersion" TEXT,
ADD COLUMN "claimedAt" TIMESTAMP(3), ADD COLUMN "ssoPropertyId" TEXT, ADD COLUMN "userAuthVersion" INTEGER;
CREATE TABLE "staff_access_configs" (
 "propertyId" TEXT PRIMARY KEY, "badgeEnabled" BOOLEAN,
 "ssoEnabled" BOOLEAN NOT NULL DEFAULT false, "provider" TEXT NOT NULL DEFAULT 'entra',
 "label" TEXT NOT NULL DEFAULT 'Corporate SSO', "issuer" TEXT, "clientId" TEXT,
 "clientSecretEncrypted" TEXT, "allowedEmailDomains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
 "autoProvision" BOOLEAN NOT NULL DEFAULT false, "defaultRole" TEXT NOT NULL DEFAULT 'front_desk',
 "revision" INTEGER NOT NULL DEFAULT 0, "testedAt" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "staff_access_configs_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
