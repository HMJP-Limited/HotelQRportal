ALTER TABLE "carts" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "carts_outletId_createdAt_idx" ON "carts"("outletId", "createdAt");
