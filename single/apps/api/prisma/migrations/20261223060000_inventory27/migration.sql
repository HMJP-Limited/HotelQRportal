BEGIN;
-- An unset route retains the original shared or outlet behaviour.
ALTER TABLE outlet_menu_items ADD COLUMN "supplyLocation" text;
CREATE TABLE store_policy27 (
 property_id text NOT NULL REFERENCES properties(id),
 item text NOT NULL REFERENCES menu_items(id),
 category text NOT NULL, document text NOT NULL, PRIMARY KEY(property_id,item)
);
CREATE TABLE store_alerts27 (
 property_id text NOT NULL REFERENCES properties(id),
 staff text NOT NULL REFERENCES users(id),
 document text NOT NULL, revision integer NOT NULL, acknowledged timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,staff,document)
);
CREATE INDEX store_action_due27 ON store_documents(property_id,source,state,updated);
COMMIT;
