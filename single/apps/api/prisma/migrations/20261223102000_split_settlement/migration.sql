-- The order remains the sole guest liability. These are reporting dimensions.
CREATE TABLE split_sales (
 id text PRIMARY KEY, order_id text NOT NULL REFERENCES prep_orders(order_id),
 section text NOT NULL CHECK (section in ('food','drinks','services')),
 destination text NOT NULL REFERENCES outlets(id), staff_id text REFERENCES users(id),
 line_ids text[] NOT NULL, version integer NOT NULL DEFAULT 1,
 UNIQUE(order_id,section)
);
CREATE INDEX split_owner ON split_sales(destination,staff_id,order_id);
CREATE TABLE split_receipts (
 payment_id text PRIMARY KEY REFERENCES payments(id), order_id text NOT NULL REFERENCES orders(id),
 collector text NOT NULL REFERENCES outlets(id), staff_id text NOT NULL REFERENCES users(id),
 target text REFERENCES split_sales(id), allocations jsonb NOT NULL,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX split_payment ON split_receipts(order_id);
CREATE INDEX split_collector ON split_receipts(collector,created);
