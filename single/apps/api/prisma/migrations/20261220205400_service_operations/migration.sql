BEGIN;
ALTER TABLE service_teams ADD COLUMN approval boolean NOT NULL DEFAULT false, ADD COLUMN exclusive text[] NOT NULL DEFAULT '{}';
ALTER TABLE service_requests ADD COLUMN routed text, ADD COLUMN "reviewAt" timestamp, ADD COLUMN "receivedAt" timestamp, ADD COLUMN "remindedAt" timestamp;
CREATE TABLE service_printer_pulses (
 "outletId" text NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,team text NOT NULL,station text NOT NULL,
 state text NOT NULL, actor text NOT NULL, checked timestamp NOT NULL DEFAULT now(),PRIMARY KEY ("outletId",team,station)
);
CREATE TABLE service_photos (
 request text PRIMARY KEY REFERENCES service_requests(id) ON DELETE CASCADE, jpeg bytea NOT NULL, created timestamp NOT NULL DEFAULT now()
);
CREATE INDEX service_photos_expiry ON service_photos(created);
CREATE INDEX service_activity_request ON service_activity("requestId",id);
CREATE FUNCTION service_progress_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
 INSERT INTO service_activity("outletId","requestId",team,actor,action) VALUES(NEW."outletId",NEW.id,coalesce(NEW.routed,NEW."serviceTeam"),coalesce(NEW."assignedStaffId",'system'),NEW.status);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_progress AFTER INSERT OR UPDATE OF status ON service_requests FOR EACH ROW EXECUTE FUNCTION service_progress_log();
COMMIT;
