ALTER TABLE "outlets" ADD COLUMN "printRoutes" JSONB, ADD COLUMN "routeRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "print_jobs" ADD COLUMN "deliveries" JSONB;
ALTER TABLE "properties" ADD COLUMN "approvedMobileOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "staff_refresh_sessions" ADD COLUMN "mobileDeviceId" TEXT;
CREATE TABLE "staff_devices" (
 "id" TEXT PRIMARY KEY, "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE,
 "digest" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'pending', "platform" TEXT NOT NULL,
 "lastUser" TEXT NOT NULL, "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("propertyId","digest")
);
CREATE INDEX "staff_refresh_sessions_mobileDeviceId_idx" ON "staff_refresh_sessions" ("mobileDeviceId");
