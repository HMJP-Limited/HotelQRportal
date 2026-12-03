BEGIN;
CREATE TABLE cash_payouts (
 id TEXT PRIMARY KEY, "requestId" TEXT NOT NULL UNIQUE,
 "orderId" TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
 "shiftId" TEXT NOT NULL REFERENCES till_shifts(id) ON DELETE RESTRICT,
 "paidBy" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 "amountMinor" INTEGER NOT NULL CHECK ("amountMinor">0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "cash_payouts_orderId_idx" ON cash_payouts ("orderId");
CREATE INDEX "cash_payouts_shiftId_idx" ON cash_payouts ("shiftId");
CREATE TABLE settlement_lines (
 id TEXT PRIMARY KEY, "outletId" TEXT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
 provider TEXT NOT NULL, reference TEXT NOT NULL, currency TEXT NOT NULL,
 "amountMinor" INTEGER NOT NULL CHECK ("amountMinor">0), batch TEXT NOT NULL,
 "recordedBy" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "paymentId" TEXT UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
 UNIQUE ("outletId", provider, reference)
);
CREATE INDEX "settlement_lines_outletId_createdAt_idx" ON settlement_lines ("outletId","createdAt");
COMMIT;
