ALTER TABLE "properties" ADD COLUMN "staffAuthTheme" TEXT;
ALTER TABLE "properties" ADD CONSTRAINT "properties_staffAuthTheme_check"
  CHECK ("staffAuthTheme" IS NULL OR "staffAuthTheme" IN (
    'aura', 'scan', 'prompt', 'workspace',
    'slate_access', 'hospitality_sand', 'graphite_security', 'quiet_focus',
    'shift_desk', 'sage_courtyard', 'ivory_identity', 'access_hub'
  ));
