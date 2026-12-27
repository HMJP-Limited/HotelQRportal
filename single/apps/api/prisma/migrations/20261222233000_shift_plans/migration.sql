-- Immutable published schedules. Resolve a shift using its hotel-local start date.
CREATE TABLE shift_plans (
  property_id text NOT NULL REFERENCES properties(id),
  revision integer NOT NULL CHECK (revision > 0),
  effective date NOT NULL,
  settings jsonb NOT NULL,
  publisher text NOT NULL REFERENCES users(id),
  reason text NOT NULL,
  published timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, revision)
);
CREATE INDEX shift_plans_dates ON shift_plans(property_id, effective, revision DESC);
