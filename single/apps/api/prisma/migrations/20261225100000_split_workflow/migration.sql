-- Additive so RC48.36 can still read the previous settlement records.
ALTER TABLE prep_tickets ADD COLUMN archived_at timestamptz,
 ADD COLUMN waiting_since timestamptz, ADD COLUMN accepted_at timestamptz,
 ADD COLUMN ready_at timestamptz;
ALTER TABLE split_sales ADD COLUMN service_rule text NOT NULL DEFAULT 'first'
 CHECK (service_rule IN ('first','proportional','source'));
CREATE TABLE split_rotation (
 destination text PRIMARY KEY REFERENCES outlets(id) ON DELETE CASCADE,
 last_staff text NOT NULL
);
CREATE INDEX prep_ticket_inbox ON prep_tickets(destination,stage) WHERE archived_at IS NULL;
CREATE INDEX split_receipts_order ON split_receipts(order_id);
CREATE TABLE split_workflow (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 settings jsonb NOT NULL
);
