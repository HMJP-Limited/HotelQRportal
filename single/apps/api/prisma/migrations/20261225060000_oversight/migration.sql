CREATE TABLE oversight_access (
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 settings jsonb NOT NULL, revision integer NOT NULL DEFAULT 1,
 PRIMARY KEY(property_id,user_id)
);
