-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "collectionPolicy" JSONB;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "directChannel" TEXT;

-- CreateTable
CREATE TABLE "collection_accounts" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "memberId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_allocations" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "accountId" TEXT,
    "ref" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "collection_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_credits" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "accountId" TEXT,
    "allocationId" TEXT,
    "orderId" TEXT,
    "amount" INTEGER NOT NULL,
    "fee" INTEGER,
    "channel" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "proposedOrder" TEXT,
    "proposer" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_postings" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "ref" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_postings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "collection_accounts_providerId_key" ON "collection_accounts"("providerId");

-- CreateIndex
CREATE UNIQUE INDEX "collection_accounts_number_key" ON "collection_accounts"("number");

-- CreateIndex
CREATE UNIQUE INDEX "collection_accounts_memberId_key" ON "collection_accounts"("memberId");

-- CreateIndex
CREATE INDEX "collection_accounts_propertyId_status_availableAt_idx" ON "collection_accounts"("propertyId", "status", "availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "collection_allocations_ref_key" ON "collection_allocations"("ref");

-- CreateIndex
CREATE INDEX "collection_allocations_propertyId_orderId_state_idx" ON "collection_allocations"("propertyId", "orderId", "state");

-- CreateIndex
CREATE INDEX "collection_allocations_accountId_amount_createdAt_idx" ON "collection_allocations"("accountId", "amount", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "collection_credits_ref_key" ON "collection_credits"("ref");

-- CreateIndex
CREATE UNIQUE INDEX "collection_credits_transactionId_key" ON "collection_credits"("transactionId");

-- CreateIndex
CREATE INDEX "collection_credits_propertyId_state_createdAt_idx" ON "collection_credits"("propertyId", "state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_postings_ref_key" ON "wallet_postings"("ref");

-- CreateIndex
CREATE INDEX "wallet_postings_propertyId_memberId_idx" ON "wallet_postings"("propertyId", "memberId");

-- Reserve once, even across replicas and parallel retries.
CREATE UNIQUE INDEX one_live_collection_per_order ON collection_allocations ("orderId") WHERE state IN ('active','starting');
CREATE UNIQUE INDEX one_live_collection_per_account ON collection_allocations ("accountId") WHERE state IN ('active','starting');
ALTER TABLE collection_accounts ADD FOREIGN KEY ("propertyId") REFERENCES properties(id), ADD FOREIGN KEY ("memberId") REFERENCES loyalty_accounts(id);
ALTER TABLE collection_allocations ADD FOREIGN KEY ("orderId") REFERENCES orders(id), ADD FOREIGN KEY ("accountId") REFERENCES collection_accounts(id), ADD CHECK (amount>0);
ALTER TABLE collection_credits ADD FOREIGN KEY ("allocationId") REFERENCES collection_allocations(id), ADD CHECK (amount>0);
ALTER TABLE wallet_postings ADD FOREIGN KEY ("memberId") REFERENCES loyalty_accounts(id), ADD CHECK (amount<>0);
