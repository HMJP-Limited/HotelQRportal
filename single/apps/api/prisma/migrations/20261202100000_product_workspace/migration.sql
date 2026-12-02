-- Preserve every existing product, outlet binding, price and inventory balance.
-- Explicit assignments and price sources are opt-in through Product Studio.
ALTER TABLE "menu_items"
  ADD COLUMN "catalogAssignmentMode" TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN "catalogOutletIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "outlet_menu_items"
  ADD COLUMN "priceSource" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_catalog_assignment_mode_check"
  CHECK ("catalogAssignmentMode" IN ('legacy', 'selected'));
ALTER TABLE "outlet_menu_items" ADD CONSTRAINT "outlet_menu_items_price_source_check"
  CHECK ("priceSource" IN ('legacy', 'default', 'custom'));
