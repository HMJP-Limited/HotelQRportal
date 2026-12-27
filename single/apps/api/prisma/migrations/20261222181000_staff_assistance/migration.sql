-- Short-lived grants for the QR Admin support view. Neither raw token is persisted.
CREATE TABLE staff_assistance (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 admin_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 staff_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 family text NOT NULL, admin_version integer NOT NULL, staff_version integer NOT NULL,
 digest text NOT NULL UNIQUE, claimed boolean NOT NULL DEFAULT false,
 expires timestamptz NOT NULL, CHECK (admin_id <> staff_id)
);
CREATE INDEX staff_assistance_expires ON staff_assistance(expires);
