-- AlterTable
ALTER TABLE "report_deliveries" ADD COLUMN     "notificationPayloadEnc" TEXT,
ADD COLUMN     "notificationTemplateLocale" TEXT,
ADD COLUMN     "notificationTemplateRevision" INTEGER;

-- CreateTable
CREATE TABLE "notification_templates" (
    "useDefault" BOOLEAN NOT NULL DEFAULT false,
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_rules" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "channels" TEXT[],
    "emailRecipientIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_events" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "guestSessionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "recipientAddressHash" TEXT,
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "eventId" TEXT,
    "dedupKey" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "recipientKind" TEXT NOT NULL,
    "recipientId" TEXT,
    "recipientLabel" TEXT NOT NULL DEFAULT 'Private recipient',
    "guestSessionId" TEXT,
    "orderId" TEXT,
    "outletId" TEXT,
    "subscriptionId" TEXT,
    "templateRevision" INTEGER NOT NULL DEFAULT 0,
    "templateLocale" TEXT NOT NULL DEFAULT 'en',
    "payloadEnc" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "provider" TEXT,
    "providerMessageId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "lastError" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "contentExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_attempts" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "deliveryId" TEXT,
    "reportDeliveryId" TEXT,
    "number" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "provider" TEXT,
    "providerMessageId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "notification_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_propertyId_event_channel_locale_key" ON "notification_templates"("propertyId", "event", "channel", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "notification_rules_propertyId_event_key" ON "notification_rules"("propertyId", "event");

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_sourceKey_key" ON "notification_events"("sourceKey");

-- CreateIndex
CREATE INDEX "notification_events_status_nextAttemptAt_idx" ON "notification_events"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "notification_events_propertyId_createdAt_idx" ON "notification_events"("propertyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_dedupKey_key" ON "notification_deliveries"("dedupKey");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_nextAttemptAt_idx" ON "notification_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "notification_deliveries_propertyId_createdAt_id_idx" ON "notification_deliveries"("propertyId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "notification_deliveries_propertyId_channel_status_createdAt_idx" ON "notification_deliveries"("propertyId", "channel", "status", "createdAt");

-- CreateIndex
CREATE INDEX "notification_attempts_propertyId_createdAt_idx" ON "notification_attempts"("propertyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notification_attempts_deliveryId_number_key" ON "notification_attempts"("deliveryId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "notification_attempts_reportDeliveryId_number_key" ON "notification_attempts"("reportDeliveryId", "number");

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "notification_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "notification_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_reportDeliveryId_fkey" FOREIGN KEY ("reportDeliveryId") REFERENCES "report_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Defensive invariants for durable delivery records.
ALTER TABLE notification_templates ADD CONSTRAINT notification_template_channel CHECK (channel IN ('email','sms','push')), ADD CONSTRAINT notification_template_locale CHECK (locale IN ('en','pcm','fr')), ADD CONSTRAINT notification_template_revision CHECK (revision > 0);
ALTER TABLE notification_rules ADD CONSTRAINT notification_rule_channels CHECK (channels <@ ARRAY['email','sms','push']::text[]), ADD CONSTRAINT notification_rule_revision CHECK (revision > 0);
ALTER TABLE notification_events ADD CONSTRAINT notification_event_state CHECK (status IN ('pending','materialized','failed')), ADD CONSTRAINT notification_event_attempts CHECK (attempts >= 0);
ALTER TABLE notification_deliveries ADD CONSTRAINT notification_delivery_channel CHECK (channel IN ('email','sms','push')), ADD CONSTRAINT notification_delivery_state CHECK (status IN ('queued','sending','accepted','delivered','failed','unknown','skipped','cancelled','bounced','complained')), ADD CONSTRAINT notification_delivery_attempts CHECK (attempts >= 0);
ALTER TABLE notification_attempts ADD CONSTRAINT notification_attempt_parent CHECK (("deliveryId" IS NOT NULL)::integer + ("reportDeliveryId" IS NOT NULL)::integer = 1), ADD CONSTRAINT notification_attempt_number CHECK (number > 0);

CREATE INDEX "notification_events_createdAt_idx" ON notification_events("createdAt");
CREATE INDEX "notification_deliveries_createdAt_idx" ON notification_deliveries("createdAt");
CREATE INDEX "notification_deliveries_contentExpiresAt_idx" ON notification_deliveries("contentExpiresAt");
CREATE INDEX "report_deliveries_createdAt_idx" ON report_deliveries("createdAt");
