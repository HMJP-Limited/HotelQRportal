-- Separate access tokens are never valid at the Staff or QR Admin endpoints.
CREATE TABLE hotel_view_devices (
 id text PRIMARY KEY,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 installation text NOT NULL,
 label text NOT NULL,
 token_hash text UNIQUE,
 family text REFERENCES staff_refresh_sessions(id) ON DELETE SET NULL,
 version int NOT NULL,
 seen timestamptz NOT NULL DEFAULT now(),
 blocked boolean NOT NULL DEFAULT false,
 UNIQUE(owner_id,installation)
);
CREATE TABLE hotel_view_options (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 settings jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE hotel_view_reads (
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 event text NOT NULL,
 seen timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,property_id,event)
);
