ALTER TABLE hotel_view_options ADD COLUMN firebase_config jsonb;
ALTER TABLE hotel_view_devices
  ADD COLUMN push_property text REFERENCES properties(id) ON DELETE SET NULL,
  ADD COLUMN push_token text,
  ADD COLUMN last_alert text,
  ADD COLUMN next_check timestamptz NOT NULL DEFAULT now();
CREATE INDEX hotel_view_push ON hotel_view_devices(next_check) WHERE push_token IS NOT NULL;
