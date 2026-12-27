CREATE TABLE native_resume (
  family_id TEXT PRIMARY KEY REFERENCES staff_refresh_sessions(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL UNIQUE REFERENCES staff_devices(id) ON DELETE CASCADE,
  verifier TEXT NOT NULL UNIQUE,
  auth_version INTEGER NOT NULL,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
