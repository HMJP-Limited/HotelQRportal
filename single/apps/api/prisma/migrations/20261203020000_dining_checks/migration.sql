BEGIN;
CREATE TABLE dining_checks (
 id TEXT PRIMARY KEY, "outletId" TEXT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
 "tableId" TEXT NOT NULL REFERENCES tables(id) ON DELETE RESTRICT,
 "openedBy" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 "closedBy" TEXT REFERENCES users(id) ON DELETE RESTRICT, "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "closedAt" TIMESTAMP(3), CHECK (("closedBy" IS NULL)=("closedAt" IS NULL))
);
CREATE UNIQUE INDEX dining_checks_open_table ON dining_checks ("tableId") WHERE "closedAt" IS NULL;
CREATE INDEX "dining_checks_outletId_openedAt_idx" ON dining_checks ("outletId","openedAt");
ALTER TABLE orders ADD COLUMN "diningCheckId" TEXT REFERENCES dining_checks(id) ON DELETE RESTRICT;
CREATE INDEX "orders_diningCheckId_idx" ON orders ("diningCheckId");
COMMIT;
