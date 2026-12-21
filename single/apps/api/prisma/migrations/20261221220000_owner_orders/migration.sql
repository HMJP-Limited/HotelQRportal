CREATE TABLE owner_order_policy (
 property_id text PRIMARY KEY REFERENCES properties(id), revision integer NOT NULL,
 per_order integer NOT NULL CHECK (per_order>=0), daily integer NOT NULL CHECK(daily>=0),
 directors text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE owner_orders (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
 outlet_id text NOT NULL REFERENCES outlets(id), creator text NOT NULL REFERENCES users(id),
 beneficiary text NOT NULL REFERENCES users(id), order_id text UNIQUE REFERENCES orders(id),
 state text NOT NULL CHECK(state IN ('requested','correction','released','approved','disputed','rejected','personal','waste','replaced')),
 revision integer NOT NULL DEFAULT 1, amount integer NOT NULL CHECK(amount>0),
 created timestamptz NOT NULL DEFAULT now(), changed timestamptz NOT NULL DEFAULT now(),
 exception_at timestamptz, exception_by text REFERENCES users(id),
 snapshot jsonb NOT NULL, history jsonb NOT NULL, CHECK(creator<>beneficiary)
);
CREATE INDEX owner_property_day ON owner_orders(property_id,created);
CREATE INDEX owner_exception_day ON owner_orders(property_id,exception_at) WHERE exception_at IS NOT NULL;
CREATE INDEX owner_beneficiary ON owner_orders(beneficiary,changed);
