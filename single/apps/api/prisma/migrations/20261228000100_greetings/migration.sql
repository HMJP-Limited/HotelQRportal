-- CreateTable
CREATE TABLE "greeting_campaigns" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "occasion" TEXT NOT NULL,
    "localDate" TEXT NOT NULL,
    "localTime" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "audience" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "testId" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "approvedBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "greeting_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "celebration_profiles" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "detailsEnc" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "celebration_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "greeting_campaigns_propertyId_status_scheduledAt_idx" ON "greeting_campaigns"("propertyId", "status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "celebration_profiles_propertyId_userId_key" ON "celebration_profiles"("propertyId", "userId");

-- AddForeignKey
ALTER TABLE "greeting_campaigns" ADD CONSTRAINT "greeting_campaigns_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "celebration_profiles" ADD CONSTRAINT "celebration_profiles_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "celebration_profiles" ADD CONSTRAINT "celebration_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
