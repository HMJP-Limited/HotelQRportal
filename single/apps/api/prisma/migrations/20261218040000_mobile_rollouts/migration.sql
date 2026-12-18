-- Null preserves the existing hotel-wide advisory for older installations.
ALTER TABLE staff_releases ADD COLUMN rollout jsonb;
CREATE TABLE staff_update_status (
  "deviceId" text PRIMARY KEY REFERENCES staff_devices(id) ON DELETE CASCADE,
  version text NOT NULL,
  target text,
  status text NOT NULL,
  "seenAt" timestamptz NOT NULL DEFAULT now()
);
