CREATE TABLE "staff_releases" (
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE,
  "platform" TEXT NOT NULL CHECK ("platform" IN ('android','ios')),
  "minimum" TEXT NOT NULL,
  "latest" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  PRIMARY KEY ("propertyId","platform")
);
