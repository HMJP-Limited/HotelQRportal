CREATE TABLE "integration_secrets" (
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "service" TEXT NOT NULL,
  "ciphertext" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("propertyId","service")
);
