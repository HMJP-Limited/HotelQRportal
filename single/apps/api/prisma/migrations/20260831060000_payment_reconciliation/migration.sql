ALTER TABLE "payments"
  ADD COLUMN "providerTransactionId" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "payments_providerRef_key" ON "payments"("providerRef");
CREATE INDEX "payments_status_updatedAt_idx" ON "payments"("status", "updatedAt");
