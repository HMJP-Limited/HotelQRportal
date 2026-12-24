CREATE TABLE pos_header_policy (
  property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  default_layout text NOT NULL CHECK (default_layout IN ('command_row', 'title_bar', 'compact')),
  overrides jsonb NOT NULL CHECK (jsonb_typeof(overrides) = 'object')
);
