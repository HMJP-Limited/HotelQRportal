CREATE TABLE "print_profiles" (
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL,
  "settings" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "changedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY ("propertyId","kind")
);
