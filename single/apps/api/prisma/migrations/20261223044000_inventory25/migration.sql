BEGIN;
-- Snapshots start on installation. Leave older lines explicitly unversioned.
CREATE TABLE store_recipe25(
 line_id text PRIMARY KEY REFERENCES order_items(id) ON DELETE CASCADE,
 property_id text NOT NULL REFERENCES properties(id),
 profile text, substitution text, parts jsonb NOT NULL, unit_cost numeric
);
CREATE INDEX store_recipe_property25 ON store_recipe25(property_id);
CREATE TABLE store_swaps25(
 document text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
 profile text NOT NULL, until_day date NOT NULL, parts jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_swaps_profile25 ON store_swaps25(property_id,profile,created DESC);
CREATE INDEX store_profiles25 ON sku_operations(property_id,(payload->>'item'),created DESC,id DESC) WHERE kind='profile';
CREATE FUNCTION store_recipe_for25(p text, product text) RETURNS TABLE(profile text,substitution text,payload jsonb)
LANGUAGE sql STABLE AS $$
 SELECT op.id,swap.document,CASE WHEN swap.document IS NULL THEN op.payload ELSE jsonb_set(op.payload,'{ingredients}',swap.parts) END
 FROM (SELECT id,payload FROM sku_operations WHERE property_id=p AND kind='profile' AND payload->>'item'=product ORDER BY created DESC,id DESC LIMIT 1) op
 LEFT JOIN LATERAL (SELECT x.document,x.parts FROM store_swaps25 x JOIN properties h ON h.id=x.property_id
 WHERE x.property_id=p AND x.profile=op.id AND x.until_day>=(now() AT TIME ZONE h."timeZone")::date ORDER BY x.created DESC LIMIT 1) swap ON true
$$;
CREATE FUNCTION store_sale_recipe25() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO store_recipe25(line_id,property_id,profile,substitution,parts,unit_cost)
 SELECT NEW.id,m."propertyId",r.profile,r.substitution,coalesce(g.parts,'[]'),g.cost
 FROM outlet_menu_items b JOIN menu_items m ON m.id=b."menuItemId"
 LEFT JOIN LATERAL store_recipe_for25(m."propertyId",m.id) r ON true
 LEFT JOIN LATERAL (
  SELECT jsonb_agg(part || jsonb_build_object('costMinor',i."costPriceMinor")) parts,
  CASE WHEN count(*)=count(i."costPriceMinor") AND bool_and((part->>'quantity')~'^[0-9]{1,10}([.][0-9]{1,8})?$')
  THEN round(sum((part->>'quantity')::numeric*i."costPriceMinor")) END cost
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload->'ingredients')='array' THEN r.payload->'ingredients' ELSE '[]' END) part
  LEFT JOIN menu_items i ON i.id=part->>'item' AND i."propertyId"=m."propertyId" AND i."stockUnit"=part->>'unit'
 ) g ON true WHERE b.id=NEW."outletMenuItemId";
 RETURN NEW;
END $$;
CREATE TRIGGER store_recipe_capture25 AFTER INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION store_sale_recipe25();

CREATE TABLE store_cases25(
 document text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
 owner_id text NOT NULL REFERENCES users(id), due date NOT NULL, opened timestamptz NOT NULL DEFAULT now(), closed timestamptz
);
CREATE INDEX store_open_cases25 ON store_cases25(property_id,owner_id,due) WHERE closed IS NULL;
CREATE TABLE store_bank25(
 property_id text NOT NULL,reference text NOT NULL,document text NOT NULL,shift_id text NOT NULL UNIQUE REFERENCES till_shifts(id),PRIMARY KEY(property_id,reference)
);
CREATE TABLE store_folios25(
 property_id text NOT NULL,stay text PRIMARY KEY,revision integer NOT NULL,charges jsonb NOT NULL,document text NOT NULL
);
CREATE TABLE store_portal25(
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id), document text NOT NULL,
 supplier text NOT NULL REFERENCES suppliers(id), channel text NOT NULL,
 digest text UNIQUE, state text NOT NULL, expires timestamptz NOT NULL,
 response jsonb, sent timestamptz, answered timestamptz, UNIQUE(document,supplier,channel)
);
CREATE INDEX store_pending25 ON store_portal25(state,expires);
CREATE TABLE store_briefs25(
 property_id text NOT NULL,staff text NOT NULL,day date NOT NULL,document text NOT NULL,
 state text NOT NULL,PRIMARY KEY(property_id,staff,day)
);
COMMIT;
