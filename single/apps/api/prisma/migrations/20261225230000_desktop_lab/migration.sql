BEGIN;
-- Lab orders never reference the sales ledger, live DVAs or real payments.
CREATE TABLE ps_lab_terminals (
 property_id text NOT NULL REFERENCES ps_compliance ON DELETE CASCADE,
 device text PRIMARY KEY REFERENCES staff_devices(id) ON DELETE CASCADE,
 actor text NOT NULL, enabled_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ps_lab_accounts ADD COLUMN unused boolean NOT NULL DEFAULT false;
ALTER TABLE ps_lab_accounts ALTER COLUMN unused SET DEFAULT true;
CREATE TABLE ps_lab_orders (
 id text PRIMARY KEY,
 property_id text NOT NULL REFERENCES ps_compliance ON DELETE CASCADE,
 device text NOT NULL, actor text NOT NULL, outlet text NOT NULL,
 item text NOT NULL, quantity integer NOT NULL CHECK(quantity>0),
 amount integer NOT NULL CHECK(amount>0),
 account text, created timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires timestamptz NOT NULL, paid timestamptz, reference text,
 UNIQUE(property_id,account), UNIQUE(property_id,reference),
 FOREIGN KEY(property_id,account) REFERENCES ps_lab_accounts(property_id,id)
);
CREATE INDEX ps_lab_orders_by_device ON ps_lab_orders(property_id,device,actor,outlet,created DESC);
ALTER TABLE ps_lab_events ADD COLUMN lab_order text REFERENCES ps_lab_orders(id);
CREATE INDEX ps_order_events ON ps_lab_events(lab_order,created DESC);
COMMIT;
