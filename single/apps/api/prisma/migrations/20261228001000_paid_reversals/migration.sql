BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE paid_order_reversals (
 id text PRIMARY KEY,
 property_id text NOT NULL,
 outlet_id text NOT NULL,
 order_id text NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
 replacement_id text REFERENCES orders(id) ON DELETE RESTRICT,
 requester text NOT NULL,
 requested_at timestamp(3) NOT NULL DEFAULT now(),
 reason text NOT NULL,
 evidence text NOT NULL,
 snapshot jsonb NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
 reviewer text,
 decided_at timestamp(3),
 decision text,
 CHECK(order_id IS DISTINCT FROM replacement_id),
 CHECK((state='pending' AND reviewer IS NULL AND decided_at IS NULL AND decision IS NULL) OR
 (state<>'pending' AND reviewer IS NOT NULL AND reviewer<>requester AND decided_at IS NOT NULL AND decision IS NOT NULL))
);
CREATE UNIQUE INDEX paid_reversal_active ON paid_order_reversals(order_id) WHERE state<>'rejected';
CREATE INDEX paid_reversal_replacement ON paid_order_reversals(replacement_id);
CREATE INDEX paid_reversal_queue ON paid_order_reversals(property_id,outlet_id,state,requested_at);
COMMIT;
