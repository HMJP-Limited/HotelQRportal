-- Only the release operator writes signed artifacts. Hotel owners assign releases to approved PCs.
CREATE TABLE pos_releases (
 version text PRIMARY KEY, envelope jsonb NOT NULL,
 "propertyId" text REFERENCES properties(id) ON DELETE CASCADE
);
CREATE TABLE pos_update_policy (
 "propertyId" text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 policy jsonb NOT NULL
);
CREATE TABLE pos_updates (
 "deviceId" text PRIMARY KEY REFERENCES staff_devices(id) ON DELETE CASCADE,
 version text, previous text, target text, job text, rollback boolean NOT NULL DEFAULT false,
 paused boolean NOT NULL DEFAULT false, immediate boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'idle', "seenAt" timestamptz, "changedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_device_digest ON staff_devices(digest) WHERE platform='windows' AND status='approved';
