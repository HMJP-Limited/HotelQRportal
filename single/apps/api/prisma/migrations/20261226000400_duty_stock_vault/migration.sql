CREATE TABLE outlet_stock_controls (
  outlet_id text PRIMARY KEY REFERENCES outlets(id),
  property_id text NOT NULL REFERENCES properties(id),
  enabled boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE duty_stock_counts (
  property_id text NOT NULL REFERENCES properties(id),
  outlet_id text NOT NULL REFERENCES outlets(id),
  shift_id text NOT NULL REFERENCES staff_shifts(id),
  staff_id text NOT NULL REFERENCES users(id),
  phase text NOT NULL CHECK (phase IN ('opening','closing')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL,
  PRIMARY KEY (shift_id,outlet_id,phase)
);
CREATE INDEX duty_stock_history ON duty_stock_counts(property_id,outlet_id,recorded_at DESC);
CREATE TABLE project_credentials (
  id text PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties(id),
  label text NOT NULL,
  category text NOT NULL,
  encrypted text NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, label)
);
