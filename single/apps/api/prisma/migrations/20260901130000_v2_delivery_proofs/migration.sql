CREATE TABLE "delivery_proofs" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdBy" TEXT NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "delivery_proofs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_proofs_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE,
  CONSTRAINT "delivery_proofs_size_check" CHECK ("sizeBytes" BETWEEN 1 AND 5242880),
  CONSTRAINT "delivery_proofs_content_type_check" CHECK ("contentType" IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT "delivery_proofs_status_check" CHECK ("status" IN ('pending', 'confirmed'))
);

CREATE UNIQUE INDEX "delivery_proofs_orderId_key" ON "delivery_proofs"("orderId");
CREATE UNIQUE INDEX "delivery_proofs_objectKey_key" ON "delivery_proofs"("objectKey");
CREATE INDEX "delivery_proofs_status_expiresAt_idx" ON "delivery_proofs"("status", "expiresAt");
