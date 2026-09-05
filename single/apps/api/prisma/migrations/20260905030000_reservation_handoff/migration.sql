ALTER TABLE "properties" ADD COLUMN "reservationUrl" TEXT;

CREATE TABLE "reservation_handoffs" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reservation_handoffs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reservation_handoffs_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE
);

CREATE INDEX "reservation_handoffs_propertyId_createdAt_idx" ON "reservation_handoffs"("propertyId", "createdAt");
