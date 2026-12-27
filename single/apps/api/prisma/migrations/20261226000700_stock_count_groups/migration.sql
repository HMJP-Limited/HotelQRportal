ALTER TABLE outlet_stock_controls ADD COLUMN menu_scope text NOT NULL DEFAULT 'all'
  CHECK (menu_scope IN ('all','drinks','food'));

CREATE TABLE duty_stock_losses (
  id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
  outlet_id text NOT NULL REFERENCES outlets(id), shift_id text NOT NULL REFERENCES staff_shifts(id),
  staff_id text NOT NULL REFERENCES users(id), recorded_by text NOT NULL REFERENCES users(id),
  item_id text NOT NULL, sku text NOT NULL, name text NOT NULL, unit text NOT NULL,
  quantity integer NOT NULL CHECK(quantity > 0), reason text NOT NULL, movement_id text UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX duty_loss_shift ON duty_stock_losses(property_id,shift_id);
CREATE INDEX duty_loss_outlet ON duty_stock_losses(property_id,outlet_id,recorded_at DESC);
