ALTER TABLE "outlets" ADD COLUMN "daypartOverride" TEXT;
ALTER TABLE "outlets" ADD COLUMN "daypartOverrideUntil" TIMESTAMP(3);
ALTER TABLE "outlet_menu_items" ADD COLUMN "kitchenStation" TEXT NOT NULL DEFAULT 'general';

ALTER TABLE "outlets" ADD CONSTRAINT "outlets_daypart_override_check"
  CHECK ("daypartOverride" IS NULL OR "daypartOverride" IN ('all_day', 'breakfast', 'lunch', 'dinner', 'late_night'));
ALTER TABLE "outlet_menu_items" ADD CONSTRAINT "outlet_menu_items_station_check"
  CHECK ("kitchenStation" IN ('general', 'hot', 'cold', 'bar', 'pastry'));
