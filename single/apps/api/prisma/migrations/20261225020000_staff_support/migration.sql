CREATE TABLE staff_support_settings (
  property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  settings jsonb NOT NULL,
  credentials jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE staff_support_requests (
  id text PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  order_id text REFERENCES orders(id) ON DELETE SET NULL,
  order_number text NOT NULL,
  requester_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('void', 'executive')),
  reason text NOT NULL,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'completed', 'declined', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at timestamptz,
  decided_by text,
  decision text
);
CREATE UNIQUE INDEX staff_support_open_request ON staff_support_requests (order_id, kind)
  WHERE state = 'open';
CREATE INDEX staff_support_queue ON staff_support_requests (property_id, state, created_at DESC);
CREATE INDEX staff_support_by_requester ON staff_support_requests (property_id, requester_id, created_at DESC);

CREATE TABLE staff_support_ai_budget (
  property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  day date NOT NULL,
  calls integer NOT NULL,
  PRIMARY KEY(property_id, day)
);
