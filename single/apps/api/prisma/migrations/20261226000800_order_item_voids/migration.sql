-- Immutable attribution for completed credits. The monetary credit remains in manager_action_requests.
CREATE TABLE order_item_voids (
  action_id text PRIMARY KEY REFERENCES manager_action_requests(id),
  order_id text NOT NULL REFERENCES orders(id),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) > 0),
  recorded_by text NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_item_voids_order ON order_item_voids(order_id);
ALTER TABLE transaction_reviews DROP CONSTRAINT transaction_reviews_action_check,
  ADD CONSTRAINT transaction_reviews_action_check CHECK (action IN ('cancel','correction','void','partial_void'));
