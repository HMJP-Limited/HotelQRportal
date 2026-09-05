ALTER TABLE "properties"
  ADD COLUMN "retentionPolicy" JSONB;

CREATE TABLE "financial_archives" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "calendarYear" INTEGER NOT NULL,
  "objectKey" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "recordCount" INTEGER NOT NULL,
  "retainedUntil" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "financial_archives_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "financial_archives_size_check" CHECK ("sizeBytes" > 0),
  CONSTRAINT "financial_archives_records_check" CHECK ("recordCount" >= 0),
  CONSTRAINT "financial_archives_sha256_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$')
);

CREATE UNIQUE INDEX "financial_archives_objectKey_key"
  ON "financial_archives"("objectKey");
CREATE UNIQUE INDEX "financial_archives_propertyId_calendarYear_key"
  ON "financial_archives"("propertyId", "calendarYear");
CREATE INDEX "financial_archives_propertyId_createdAt_idx"
  ON "financial_archives"("propertyId", "createdAt");

ALTER TABLE "financial_archives"
  ADD CONSTRAINT "financial_archives_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
