CREATE TABLE "print_jobs" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "payload" BYTEA NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3),
  "lastError" TEXT,
  "printedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "print_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "print_jobs_provider_check"
    CHECK ("provider" IN ('epson_escpos', 'star_escpos')),
  CONSTRAINT "print_jobs_status_check"
    CHECK ("status" IN ('pending', 'printing', 'failed', 'printed', 'dlq')),
  CONSTRAINT "print_jobs_attempts_check" CHECK ("attempts" >= 0),
  CONSTRAINT "print_jobs_payload_hash_check" CHECK ("payloadHash" ~ '^[a-f0-9]{64}$')
);

CREATE UNIQUE INDEX "print_jobs_orderId_key" ON "print_jobs"("orderId");
CREATE INDEX "print_jobs_status_nextAttemptAt_idx" ON "print_jobs"("status", "nextAttemptAt");
CREATE INDEX "print_jobs_propertyId_createdAt_idx" ON "print_jobs"("propertyId", "createdAt");

ALTER TABLE "print_jobs"
  ADD CONSTRAINT "print_jobs_propertyId_fkey" FOREIGN KEY ("propertyId")
    REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "print_jobs_outletId_fkey" FOREIGN KEY ("outletId")
    REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "print_jobs_orderId_fkey" FOREIGN KEY ("orderId")
    REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
