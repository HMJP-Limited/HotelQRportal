CREATE TABLE staff_ai_configuration (
  property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  config jsonb NOT NULL
);

CREATE TABLE staff_ai_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  provider_id text NOT NULL,
  provider_name text NOT NULL,
  model text NOT NULL,
  task text NOT NULL,
  outcome text NOT NULL,
  latency_ms integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX staff_ai_activity_recent
  ON staff_ai_activity (property_id, created_at DESC, id DESC);
CREATE INDEX staff_ai_activity_by_provider
  ON staff_ai_activity (property_id, provider_id, created_at DESC, id DESC);
CREATE INDEX staff_ai_activity_retention ON staff_ai_activity (created_at);
