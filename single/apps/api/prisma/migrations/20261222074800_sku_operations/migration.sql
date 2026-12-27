BEGIN;
CREATE TABLE sku_operations (
 id text PRIMARY KEY,
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 actor text NOT NULL, kind text NOT NULL, payload jsonb NOT NULL,
 state text NOT NULL CHECK (state IN ('pending','scheduled','completed','cancelled','conflict')),
 reviewer text, due timestamptz, created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sku_operations_property ON sku_operations(property_id, created DESC);
CREATE INDEX sku_operations_due ON sku_operations(due) WHERE state='scheduled';
COMMIT;
