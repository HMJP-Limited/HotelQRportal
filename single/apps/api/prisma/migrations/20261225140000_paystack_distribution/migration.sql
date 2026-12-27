-- Independent of preparation routing and staff attribution.
CREATE TABLE ps_policies (
 property_id text REFERENCES properties(id), version int NOT NULL, config jsonb NOT NULL,
 author text NOT NULL, created timestamptz NOT NULL DEFAULT now(), reviewer text, decided timestamptz,
 status text NOT NULL DEFAULT 'pending', PRIMARY KEY(property_id,version)
);
CREATE UNIQUE INDEX ps_one_active ON ps_policies(property_id) WHERE status='active';
CREATE UNIQUE INDEX ps_one_pending ON ps_policies(property_id) WHERE status='pending';
CREATE TABLE ps_banks (
 property_id text REFERENCES properties(id), code text NOT NULL UNIQUE, details jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(property_id,code)
);
-- Dedicated DVA bindings are never returned to the general pool, even when paused.
CREATE TABLE ps_bindings (
 property_id text REFERENCES properties(id), account_id text PRIMARY KEY REFERENCES collection_accounts(id),
 signature text NOT NULL, code text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ps_plans (
 property_id text NOT NULL, version int NOT NULL, ref text PRIMARY KEY, order_id text REFERENCES orders(id),
 outlet text NOT NULL, channel text NOT NULL, amount int NOT NULL CHECK(amount>0), plan jsonb NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), payment_id text UNIQUE REFERENCES payments(id),
 fee int, paid timestamptz, issue text, recovered int NOT NULL DEFAULT 0,
 FOREIGN KEY(property_id,version) REFERENCES ps_policies(property_id,version)
);
CREATE INDEX ps_reports ON ps_plans(property_id,paid);
CREATE INDEX ps_reservations ON ps_plans(property_id,created);
CREATE TABLE ps_lines (
 ref text REFERENCES ps_plans(ref), recipient text NOT NULL, amount int NOT NULL CHECK(amount>=0),
 state text NOT NULL, transfer_ref text UNIQUE, maker text, checker text, evidence text, updated timestamptz DEFAULT now(),
 PRIMARY KEY(ref,recipient)
);
CREATE TABLE ps_events (
 id bigserial PRIMARY KEY, property_id text REFERENCES properties(id), actor text NOT NULL,
 action text NOT NULL, subject text NOT NULL, note text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ps_events_property ON ps_events(property_id,id);
ALTER TABLE ps_lines ADD COLUMN transfer_fee int;
