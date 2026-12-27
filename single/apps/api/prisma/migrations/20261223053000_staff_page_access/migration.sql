BEGIN;
CREATE TABLE staff_page_grants(
 assignment_id text PRIMARY KEY REFERENCES role_assignments(id) ON DELETE CASCADE,
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 outlet_id text,
 role text NOT NULL,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 tasks text[] NOT NULL DEFAULT '{}',
 revision integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_page_grants_user ON staff_page_grants(user_id, property_id);
COMMIT;
