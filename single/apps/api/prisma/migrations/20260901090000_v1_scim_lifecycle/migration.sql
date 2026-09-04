ALTER TABLE "users" ADD COLUMN "scimExternalId" TEXT;
CREATE UNIQUE INDEX "users_scimExternalId_key" ON "users"("scimExternalId");
