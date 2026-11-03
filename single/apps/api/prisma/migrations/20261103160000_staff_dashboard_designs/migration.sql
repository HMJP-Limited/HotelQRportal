-- Extend the allowlist without changing an installation's currently active theme.
BEGIN;
ALTER TABLE "properties" DROP CONSTRAINT "properties_staff_portal_theme_check";
ALTER TABLE "properties" ADD CONSTRAINT "properties_staff_portal_theme_check"
  CHECK ("staffPortalTheme" IN (
    'slate_operations', 'graphite_night',
    'command_desk', 'service_workspace', 'minimal_ledger',
    'courtyard', 'concierge', 'heritage_desk',
    'night_shift', 'dispatch', 'focus_console'
  ));
COMMIT;
