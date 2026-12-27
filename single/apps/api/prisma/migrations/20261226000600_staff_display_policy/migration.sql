CREATE TABLE staff_display_policy (
  property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  policy jsonb NOT NULL,
  revision integer NOT NULL CHECK (revision > 0)
);
