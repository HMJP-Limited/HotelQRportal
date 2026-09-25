ALTER TABLE "property_integration_configs"
  DROP CONSTRAINT IF EXISTS "property_integrations_psp_check";

ALTER TABLE "property_integration_configs"
  ADD CONSTRAINT "property_integrations_psp_check"
  CHECK ("pspProvider" IN ('paystack', 'flutterwave', 'stripe'));
