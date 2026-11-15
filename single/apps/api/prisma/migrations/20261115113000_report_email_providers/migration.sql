ALTER TABLE "report_email_channels" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'smtp', ADD COLUMN "apiKeysEnc" JSONB, ADD COLUMN "nativeWebhookSecretsEnc" JSONB;
ALTER TABLE "report_deliveries" ADD COLUMN "provider" TEXT, ADD COLUMN "providerMessageId" TEXT, ADD COLUMN "recipientAddressHash" TEXT;
CREATE UNIQUE INDEX "report_deliveries_propertyId_provider_providerMessageId_key" ON "report_deliveries"("propertyId", "provider", "providerMessageId");
