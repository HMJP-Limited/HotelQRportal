CREATE TABLE staff_desk_items (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id TEXT NOT NULL REFERENCES outlets(id),
  kind TEXT NOT NULL CHECK (kind IN ('handover','available','unavailable','swap')),
  author TEXT NOT NULL REFERENCES users(id),
  assignee TEXT REFERENCES users(id),
  title TEXT NOT NULL, note TEXT NOT NULL, urgent BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  starts TIMESTAMPTZ, ends TIMESTAMPTZ, shift_id TEXT,
  history JSONB NOT NULL DEFAULT '[]'
);
CREATE INDEX staff_desk_queue ON staff_desk_items(property_id, outlet_id, kind, updated DESC);
CREATE UNIQUE INDEX staff_desk_swap ON staff_desk_items(shift_id) WHERE kind = 'swap' AND status IN ('offered','pending');
