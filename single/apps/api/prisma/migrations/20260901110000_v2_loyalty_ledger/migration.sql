ALTER TABLE "orders" ADD COLUMN "loyaltyAccountId" TEXT;

CREATE TABLE "loyalty_accounts" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "memberCode" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "pinHash" TEXT NOT NULL,
  "pointsBalance" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "loyalty_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_accounts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "loyalty_accounts_propertyId_memberCode_key" ON "loyalty_accounts"("propertyId", "memberCode");
CREATE INDEX "loyalty_accounts_propertyId_status_idx" ON "loyalty_accounts"("propertyId", "status");

CREATE TABLE "loyalty_entries" (
  "id" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "orderId" TEXT,
  "type" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "valueMinor" INTEGER NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT NOT NULL,
  "reason" TEXT,
  "actorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_entries_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "loyalty_accounts"("id") ON DELETE RESTRICT,
  CONSTRAINT "loyalty_entries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "loyalty_entries_accountId_idempotencyKey_key" ON "loyalty_entries"("accountId", "idempotencyKey");
CREATE INDEX "loyalty_entries_orderId_idx" ON "loyalty_entries"("orderId");
CREATE INDEX "loyalty_entries_accountId_createdAt_idx" ON "loyalty_entries"("accountId", "createdAt");

ALTER TABLE "orders" ADD CONSTRAINT "orders_loyaltyAccountId_fkey" FOREIGN KEY ("loyaltyAccountId") REFERENCES "loyalty_accounts"("id") ON DELETE SET NULL;
