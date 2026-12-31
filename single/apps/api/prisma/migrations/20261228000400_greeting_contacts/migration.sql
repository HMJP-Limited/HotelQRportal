CREATE TABLE "greeting_contacts" (
  id TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "addressHash" TEXT NOT NULL,
  "detailsEnc" TEXT,
  "tokenHash" TEXT NOT NULL,
  "memberId" TEXT,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "withdrawnAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "greeting_contacts_propertyId_addressHash_key" ON greeting_contacts ("propertyId","addressHash");
CREATE UNIQUE INDEX "greeting_contacts_propertyId_tokenHash_key" ON greeting_contacts ("propertyId","tokenHash");
CREATE UNIQUE INDEX "greeting_contacts_propertyId_memberId_key" ON greeting_contacts ("propertyId","memberId");
