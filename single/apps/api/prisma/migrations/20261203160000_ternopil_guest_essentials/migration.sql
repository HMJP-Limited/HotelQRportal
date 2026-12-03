BEGIN;
-- This property-specific catalogue update preserves every existing order and product ID.
UPDATE menu_items SET "isActive" = false, revision = revision + 1
WHERE "propertyId" = 'c0749c90-226e-47fb-8cb7-d97ea02271f8'
  AND sku IN ('PERF-JOLLOF', 'PERF-SUYA', 'PERF-ZOBO') AND "isActive";
UPDATE outlet_menu_items b SET "isAvailable" = false, revision = b.revision + 1
FROM menu_items m WHERE m.id = b."menuItemId" AND b."isAvailable"
  AND m."propertyId" = 'c0749c90-226e-47fb-8cb7-d97ea02271f8'
  AND m.sku IN ('PERF-JOLLOF','PERF-SUYA','PERF-ZOBO');

INSERT INTO menu_items (id, "propertyId", sku, "baseNameI18n", "baseDescI18n", "sourceData", "basePriceMinor",
  "catalogManaged", "stockUnit", "isActive", "allergenTags", "dietaryTags")
SELECT gen_random_uuid()::text, p.id, v.sku, jsonb_build_object('en',v.title), '{}'::jsonb,
  CASE WHEN v.service IS NULL THEN '{"source_group":"personal_care"}'::jsonb ELSE jsonb_build_object('hotelService',v.service) END,
  v.price, true, v.unit, v.service IS NOT NULL, ARRAY[]::text[], ARRAY[]::text[]
FROM properties p CROSS JOIN (VALUES
  ('TDH-CARE-BRUSH','Toothbrush',NULL::text,NULL::integer,'piece'),
  ('TDH-CARE-PASTE','Travel toothpaste',NULL,NULL,'tube'),
  ('TDH-CARE-COMB','Pocket comb',NULL,NULL,'piece'),
  ('TDH-CARE-RAZOR','Disposable razor',NULL,NULL,'piece'),
  ('TDH-CARE-CAP','Shower cap',NULL,NULL,'piece'),
  ('TDH-SVC-TOWELS','Fresh towels','towels',100000,'towel'),
  ('TDH-SVC-CONCIERGE','Concierge','concierge',0,'request'),
  ('TDH-SVC-SPA','Spa appointment','spa',0,'appointment')
) v(sku,title,service,price,unit)
WHERE p.id = 'c0749c90-226e-47fb-8cb7-d97ea02271f8' AND p."baseCurrency" = 'NGN'
ON CONFLICT ("propertyId",sku) DO NOTHING;

INSERT INTO outlet_menu_items (id, "outletId", "menuItemId", "priceMinor", currency, "priceSource", "availabilityWindows")
SELECT gen_random_uuid()::text, o.id, m.id, m."basePriceMinor", 'NGN', 'default', '["all_day"]'::jsonb
FROM outlets o JOIN menu_items m ON m."propertyId" = o."propertyId"
WHERE o."propertyId" = 'c0749c90-226e-47fb-8cb7-d97ea02271f8' AND o.status = 'active'
  AND m.sku IN ('TDH-SVC-TOWELS','TDH-SVC-CONCIERGE','TDH-SVC-SPA') AND m."sourceData" ? 'hotelService'
ON CONFLICT ("outletId","menuItemId") DO NOTHING;
COMMIT;
