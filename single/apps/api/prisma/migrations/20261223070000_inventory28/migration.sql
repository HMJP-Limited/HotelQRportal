BEGIN;
-- Signed reviews are append-only. Product and balance records remain untouched.
CREATE TABLE store_runs28 (
 document text PRIMARY KEY REFERENCES store_documents(id) DEFERRABLE INITIALLY DEFERRED,
 property_id text NOT NULL REFERENCES properties(id), location text NOT NULL,
 snapshot jsonb NOT NULL, signed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_runs28_location ON store_runs28(property_id,location,signed_at DESC);
CREATE INDEX store_profile28 ON sku_operations(property_id,(payload->>'item'),created DESC,id DESC) WHERE kind='profile';
-- A blind count already blocks physical stock posting. Also block new reservations,
-- without preventing release of a previously held order.
CREATE FUNCTION store_freeze28() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.reserved>OLD.reserved AND EXISTS(SELECT FROM store_sessions WHERE property_id=NEW."propertyId"
    AND location=NEW."locationKey" AND closed_at IS NULL AND frozen_until>now()) THEN
   RAISE EXCEPTION 'Stock count in progress';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER store_freeze28 BEFORE UPDATE OF reserved ON stock_balances FOR EACH ROW EXECUTE FUNCTION store_freeze28();

CREATE FUNCTION store_supply28(p text, outlet text)
RETURNS TABLE(binding text, component text, location text, needed numeric, free int)
LANGUAGE sql STABLE AS $$
 WITH bindings AS MATERIALIZED (
 SELECT b.id, b."menuItemId" item,b."supplyLocation" route,b."stockMode" mode,m."stockTracked" tracked,
 m."stockUnit" unit, prof.payload
 FROM outlet_menu_items b JOIN menu_items m ON m.id=b."menuItemId"
 LEFT JOIN LATERAL store_recipe_for25(p,m.id) prof ON true
 WHERE m."propertyId"=p AND b."outletId"=outlet
 ), parts AS (
 SELECT id,item,coalesce(route,case when mode='outlet' then outlet else 'shared' end) loc,1::numeric qty,unit FROM bindings WHERE tracked
 UNION ALL
 SELECT b.id,i->>'item',coalesce(b.route,r."supplyLocation",case when r."stockMode"='outlet' then outlet else 'shared' end),
 (i->>'quantity')::numeric,i->>'unit' FROM bindings b
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN b.payload->>'consume'='true' THEN b.payload->'ingredients' ELSE '[]'::jsonb END) i
 LEFT JOIN outlet_menu_items r ON r."menuItemId"=i->>'item' AND r."outletId"=outlet
 )
 SELECT a.id,a.item,a.loc,a.qty,
 CASE WHEN m.id IS NULL OR m."stockTracked" IS NOT TRUE OR m."stockUnit" IS DISTINCT FROM a.unit
 OR EXISTS(SELECT FROM store_holds WHERE balance=s.id)
 OR EXISTS(SELECT FROM store_sessions WHERE property_id=p AND store_sessions.location=a.loc AND closed_at IS NULL AND frozen_until>now())
 OR EXISTS(SELECT FROM store_periods WHERE property_id=p AND store_periods.location=a.loc AND day=(now() AT TIME ZONE h."timeZone")::date)
 THEN 0 ELSE greatest(0,s."onHand"-s.reserved-coalesce((SELECT sum(l.remaining) FROM sku_lots l WHERE l.balance_id=s.id AND l.remaining>0 AND
 (l.expires<(now() AT TIME ZONE h."timeZone")::date OR EXISTS(SELECT FROM store_isolated x WHERE x.batch=l.id))),0))::int END
 FROM parts a JOIN properties h ON h.id=p
 LEFT JOIN menu_items m ON m.id=a.item AND m."propertyId"=p
 LEFT JOIN stock_balances s ON s."menuItemId"=a.item AND s."propertyId"=p AND s."locationKey"=a.loc
$$;
COMMIT;
