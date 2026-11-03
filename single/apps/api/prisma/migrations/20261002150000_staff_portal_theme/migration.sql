ALTER TABLE "properties" ADD COLUMN "staffPortalTheme" TEXT NOT NULL DEFAULT 'slate_operations';
ALTER TABLE "properties" ADD CONSTRAINT "properties_staff_portal_theme_check"
  CHECK ("staffPortalTheme" IN ('slate_operations', 'graphite_night'));
