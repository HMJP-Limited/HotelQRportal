ALTER TABLE "orders" ADD COLUMN "scheduledFor" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "releaseAt" TIMESTAMP(3);

CREATE INDEX "orders_outletId_releaseAt_idx" ON "orders"("outletId", "releaseAt");
