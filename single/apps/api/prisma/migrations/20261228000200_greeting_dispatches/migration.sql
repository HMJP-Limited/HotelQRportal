-- CreateTable
CREATE TABLE "greeting_dispatches" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT,
    "addressHash" TEXT NOT NULL,
    "test" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "greeting_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "greeting_dispatches_propertyId_campaignId_idx" ON "greeting_dispatches"("propertyId", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "greeting_dispatches_propertyId_key_key" ON "greeting_dispatches"("propertyId", "key");

-- AddForeignKey
ALTER TABLE "greeting_dispatches" ADD CONSTRAINT "greeting_dispatches_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
