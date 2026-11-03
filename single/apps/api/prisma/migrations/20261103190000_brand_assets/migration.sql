ALTER TABLE "properties" ADD COLUMN "brandRevision" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "brand_assets" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "fileName" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "brand_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "brand_assets_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "brand_assets_kind_check" CHECK ("kind" IN ('logo', 'logo_dark', 'icon', 'hero')),
  CONSTRAINT "brand_assets_dimensions_check" CHECK ("width" > 0 AND "height" > 0),
  CONSTRAINT "brand_assets_size_check" CHECK (octet_length("data") BETWEEN 1 AND 5242880 AND "sizeBytes" = octet_length("data"))
);
CREATE UNIQUE INDEX "brand_assets_propertyId_kind_key" ON "brand_assets"("propertyId", "kind");
