ALTER TABLE "firs_provider_configs"
  ALTER COLUMN "merchantTin" DROP NOT NULL,
  ALTER COLUMN "credentialsRef" DROP NOT NULL;

CREATE TABLE "property_integration_configs" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "pmsProvider" TEXT NOT NULL DEFAULT 'local_ledger',
  "pmsCredentialsRef" TEXT,
  "pspProvider" TEXT NOT NULL DEFAULT 'paystack',
  "pspCredentialsRef" TEXT,
  "printerProvider" TEXT NOT NULL DEFAULT 'none',
  "printerEndpoint" TEXT,
  "printerCredentialsRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "property_integration_configs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "property_integrations_pms_check"
    CHECK ("pmsProvider" IN ('none', 'local_ledger', 'opera', 'protel')),
  CONSTRAINT "property_integrations_psp_check"
    CHECK ("pspProvider" IN ('paystack', 'flutterwave', 'stripe')),
  CONSTRAINT "property_integrations_printer_check"
    CHECK ("printerProvider" IN ('none', 'epson_escpos', 'star_escpos')),
  CONSTRAINT "property_integrations_printer_endpoint_check"
    CHECK (("printerProvider" = 'none' AND "printerEndpoint" IS NULL) OR
           ("printerProvider" <> 'none' AND "printerEndpoint" IS NOT NULL))
);

CREATE UNIQUE INDEX "property_integration_configs_propertyId_key"
  ON "property_integration_configs"("propertyId");

ALTER TABLE "property_integration_configs"
  ADD CONSTRAINT "property_integration_configs_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "firs_provider_configs"
  ADD CONSTRAINT "firs_provider_mode_check"
  CHECK ("mode" IN ('disabled', 'sandbox', 'live')),
  ADD CONSTRAINT "firs_provider_name_check"
  CHECK ("provider" IN ('none', 'local_sandbox', 'nibss_ninvoicex')),
  ADD CONSTRAINT "firs_provider_enabled_fields_check"
  CHECK (
    ("mode" = 'disabled' AND "provider" = 'none') OR
    ("mode" <> 'disabled' AND "provider" <> 'none' AND "merchantTin" IS NOT NULL)
  );
