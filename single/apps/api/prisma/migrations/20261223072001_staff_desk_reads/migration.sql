CREATE TABLE staff_desk_reads (
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  staff TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  PRIMARY KEY (property_id, staff, item)
);
