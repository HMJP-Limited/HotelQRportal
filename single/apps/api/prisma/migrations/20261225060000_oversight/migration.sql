CREATE TABLE oversight_access (
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 settings jsonb NOT NULL, revision integer NOT NULL DEFAULT 1,
 PRIMARY KEY(property_id,user_id)
);

CREATE TABLE oversight_tax (
 property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 period date NOT NULL,
 category text NOT NULL,
 kind text NOT NULL,
 reference text NOT NULL,
 amount bigint NOT NULL,
 evidence text NOT NULL,
 actor_id text NOT NULL,
 recorded timestamptz NOT NULL DEFAULT now(),
 UNIQUE(property_id,category,kind,reference)
);
CREATE INDEX oversight_tax_period ON oversight_tax(property_id,period);
