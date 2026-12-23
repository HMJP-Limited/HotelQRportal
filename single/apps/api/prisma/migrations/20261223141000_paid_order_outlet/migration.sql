-- Keep collection, reconciliation and fulfillment history on paid transfers.
CREATE TABLE paid_order_outlets (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  outlet_id TEXT NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT
);
CREATE INDEX paid_order_outlets_outlet_idx ON paid_order_outlets(outlet_id);
