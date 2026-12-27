BEGIN;
CREATE TABLE sku_options (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 settings jsonb NOT NULL DEFAULT '{}', revision integer NOT NULL DEFAULT 0
);
CREATE TABLE sku_links (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 item_id text NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
 code text NOT NULL, normalized text NOT NULL, details jsonb NOT NULL,
 state text NOT NULL CHECK (state IN ('pending','active','declined','retired')),
 actor text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sku_one_live ON sku_links(property_id,normalized) WHERE state='active';
CREATE UNIQUE INDEX sku_one_request ON sku_links(property_id,normalized,item_id) WHERE state='pending';
CREATE INDEX sku_product ON sku_links(property_id,item_id);
CREATE TABLE sku_events (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 actor text NOT NULL, action text NOT NULL, details jsonb NOT NULL,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sku_history ON sku_events(property_id,created DESC);
COMMIT;
