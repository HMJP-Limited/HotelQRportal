-- One physical update store per installation. Never infer the operator from the first tenant.
CREATE TABLE pos_retention (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1,
  settings jsonb NOT NULL DEFAULT '{"enabled":true,"standard":3,"legacy":3,"setup":3,"grace":48,"postPublish":true,"daily":true,"threshold":90}',
  pins text[] NOT NULL DEFAULT '{}',
  requested text CHECK (requested IN ('preview','run')),
  queue jsonb NOT NULL DEFAULT '{}',
  snapshot jsonb NOT NULL DEFAULT '{}',
  checked_at timestamptz, fault text
);
CREATE TABLE pos_release_archive (
  sha text PRIMARY KEY CHECK (sha ~ '^[a-f0-9]{64}$'),
  version text NOT NULL, kind text NOT NULL CHECK (kind IN ('standard','legacy','setup')),
  details jsonb NOT NULL, retired_at timestamptz NOT NULL DEFAULT now(),
  cleaned_at timestamptz, freed bigint NOT NULL DEFAULT 0
);
CREATE TABLE pos_retention_log (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL,
  action text NOT NULL, details jsonb NOT NULL
);
-- Even a transient new dependency restarts the full grace period.
CREATE FUNCTION pos_retention_reference() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE pos_retention SET queue=queue-ARRAY[coalesce(NEW.version,''),coalesce(NEW.target,''),coalesce(NEW.previous,'')]
    WHERE queue ?| ARRAY[NEW.version,NEW.target,NEW.previous];
  RETURN NEW;
END $$;
CREATE TRIGGER pos_retention_reference AFTER INSERT OR UPDATE OF version,previous,target ON pos_updates
FOR EACH ROW EXECUTE FUNCTION pos_retention_reference();
