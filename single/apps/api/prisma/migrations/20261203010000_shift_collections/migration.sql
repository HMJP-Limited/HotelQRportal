BEGIN;
ALTER TABLE business_days ADD COLUMN "collectionMode" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE business_days ALTER COLUMN "collectionMode" SET DEFAULT 'explicit';
ALTER TABLE orders ADD COLUMN "trackCashCollection" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE orders ALTER COLUMN "trackCashCollection" SET DEFAULT true;
CREATE TABLE till_shifts (
 id TEXT PRIMARY KEY, "businessDayId" TEXT NOT NULL REFERENCES business_days(id) ON DELETE RESTRICT,
 "registerName" TEXT NOT NULL, "cashierId" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 "openingMinor" INTEGER NOT NULL CHECK ("openingMinor" >= 0),
 "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "closedAt" TIMESTAMP(3), "countedMinor" INTEGER CHECK ("countedMinor" >= 0), "expectedMinor" INTEGER,
 CHECK (("closedAt" IS NULL AND "countedMinor" IS NULL AND "expectedMinor" IS NULL) OR
        ("closedAt" IS NOT NULL AND "countedMinor" IS NOT NULL AND "expectedMinor" IS NOT NULL))
);
CREATE INDEX "till_shifts_businessDayId_openedAt_idx" ON till_shifts ("businessDayId","openedAt");
CREATE UNIQUE INDEX till_shifts_open_register ON till_shifts ("businessDayId",lower("registerName")) WHERE "closedAt" IS NULL;
CREATE UNIQUE INDEX till_shifts_open_cashier ON till_shifts ("businessDayId","cashierId") WHERE "closedAt" IS NULL;
CREATE TABLE cash_collections (
 id TEXT PRIMARY KEY, "requestId" TEXT NOT NULL UNIQUE,
 "shiftId" TEXT NOT NULL REFERENCES till_shifts(id) ON DELETE RESTRICT,
 "orderId" TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
 "collectorId" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 "amountMinor" INTEGER NOT NULL CHECK ("amountMinor" > 0),
 "tenderedMinor" INTEGER NOT NULL CHECK ("tenderedMinor" >= "amountMinor"),
 "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "cash_collections_orderId_collectedAt_idx" ON cash_collections ("orderId","collectedAt");
CREATE INDEX "cash_collections_shiftId_collectedAt_idx" ON cash_collections ("shiftId","collectedAt");
COMMIT;
