BEGIN;
ALTER TABLE "brand_assets" DROP CONSTRAINT "brand_assets_kind_check";
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_kind_check"
  CHECK ("kind" IN ('logo', 'logo_dark', 'icon', 'favicon', 'hero'));
COMMIT;
