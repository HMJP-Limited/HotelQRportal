-- CreateTable
CREATE TABLE "report_schedules" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "pack" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "localTime" TEXT NOT NULL DEFAULT '07:00',
    "weekStart" INTEGER NOT NULL DEFAULT 1,
    "fiscalStartMonth" INTEGER NOT NULL DEFAULT 1,
    "deliveryDay" INTEGER NOT NULL DEFAULT 1,
    "graceHours" INTEGER NOT NULL DEFAULT 0,
    "outletIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "formats" TEXT[] DEFAULT ARRAY['pdf', 'xlsx', 'csv']::TEXT[],
    "recipientIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "channels" TEXT[] DEFAULT ARRAY['in_app']::TEXT[],
    "retentionDays" INTEGER NOT NULL DEFAULT 90,
    "status" TEXT NOT NULL DEFAULT 'paused',
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_runs" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "scheduleId" TEXT,
    "requestHash" TEXT NOT NULL DEFAULT '',
    "cleanupKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cleanedAt" TIMESTAMP(3),
    "sourceKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "pack" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'on_demand',
    "timeZone" TEXT NOT NULL,
    "localFrom" TEXT NOT NULL,
    "localTo" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "outletIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "formats" TEXT[] DEFAULT ARRAY['pdf', 'xlsx', 'csv']::TEXT[],
    "recipientIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "channels" TEXT[] DEFAULT ARRAY['in_app']::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'queued',
    "quality" TEXT NOT NULL DEFAULT 'preliminary',
    "definitionVersion" TEXT NOT NULL DEFAULT 'report-v1',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "supersedesId" TEXT,
    "snapshotKey" TEXT,
    "snapshotHash" TEXT,
    "preview" JSONB,
    "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,
    "generatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "hold" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_artifacts" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_recipients" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "packs" TEXT[],
    "outletIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "inAppEnabled" BOOLEAN NOT NULL DEFAULT true,
    "verificationEmail" TEXT,
    "verifiedEmail" TEXT,
    "emailVerifiedAt" TIMESTAMP(3),
    "verificationHash" TEXT,
    "verificationExpiresAt" TIMESTAMP(3),
    "verificationAttempts" INTEGER NOT NULL DEFAULT 0,
    "verificationSentAt" TIMESTAMP(3),
    "suppressedReason" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_deliveries" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "messageId" TEXT,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_notifications" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_email_channels" (
    "propertyId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "host" TEXT NOT NULL DEFAULT '',
    "port" INTEGER NOT NULL DEFAULT 587,
    "secure" BOOLEAN NOT NULL DEFAULT false,
    "fromName" TEXT NOT NULL DEFAULT '',
    "fromEmail" TEXT NOT NULL DEFAULT '',
    "username" TEXT NOT NULL DEFAULT '',
    "passwordEnc" TEXT,
    "webhookSecretEnc" TEXT,
    "testedAt" TIMESTAMP(3),
    "testedRevision" INTEGER,
    "verificationHash" TEXT,
    "verificationExpiresAt" TIMESTAMP(3),
    "verificationUserId" TEXT,
    "verificationAttempts" INTEGER NOT NULL DEFAULT 0,
    "verificationSentAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_email_channels_pkey" PRIMARY KEY ("propertyId")
);

-- CreateTable
CREATE TABLE "report_webhook_receipts" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_webhook_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_schedules_status_nextRunAt_idx" ON "report_schedules"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "report_schedules_propertyId_createdAt_idx" ON "report_schedules"("propertyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "report_runs_sourceKey_key" ON "report_runs"("sourceKey");

-- CreateIndex
CREATE INDEX "report_runs_status_nextAttemptAt_idx" ON "report_runs"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "report_runs_propertyId_createdAt_id_idx" ON "report_runs"("propertyId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "report_runs_propertyId_supersedesId_revision_key" ON "report_runs"("propertyId", "supersedesId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "report_artifacts_runId_format_key" ON "report_artifacts"("runId", "format");

-- CreateIndex
CREATE UNIQUE INDEX "report_recipients_propertyId_userId_key" ON "report_recipients"("propertyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "report_deliveries_messageId_key" ON "report_deliveries"("messageId");

-- CreateIndex
CREATE INDEX "report_deliveries_status_nextAttemptAt_idx" ON "report_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "report_deliveries_propertyId_createdAt_id_idx" ON "report_deliveries"("propertyId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "report_deliveries_runId_recipientId_channel_key" ON "report_deliveries"("runId", "recipientId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "report_notifications_deliveryId_key" ON "report_notifications"("deliveryId");

-- CreateIndex
CREATE INDEX "report_notifications_userId_readAt_createdAt_idx" ON "report_notifications"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "report_webhook_receipts_propertyId_eventId_key" ON "report_webhook_receipts"("propertyId", "eventId");

-- AddForeignKey
ALTER TABLE "report_schedules" ADD CONSTRAINT "report_schedules_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "report_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_artifacts" ADD CONSTRAINT "report_artifacts_runId_fkey" FOREIGN KEY ("runId") REFERENCES "report_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_artifacts" ADD CONSTRAINT "report_artifacts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_recipients" ADD CONSTRAINT "report_recipients_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_recipients" ADD CONSTRAINT "report_recipients_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_deliveries" ADD CONSTRAINT "report_deliveries_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_deliveries" ADD CONSTRAINT "report_deliveries_runId_fkey" FOREIGN KEY ("runId") REFERENCES "report_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_deliveries" ADD CONSTRAINT "report_deliveries_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "report_recipients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_notifications" ADD CONSTRAINT "report_notifications_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_notifications" ADD CONSTRAINT "report_notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_notifications" ADD CONSTRAINT "report_notifications_runId_fkey" FOREIGN KEY ("runId") REFERENCES "report_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_notifications" ADD CONSTRAINT "report_notifications_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "report_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_email_channels" ADD CONSTRAINT "report_email_channels_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_webhook_receipts" ADD CONSTRAINT "report_webhook_receipts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

