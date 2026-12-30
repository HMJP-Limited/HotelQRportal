BEGIN;
-- The room row remains the single current work item. Each closed segment
-- starts one immutable generation, including moves on older PMS clients.
ALTER TABLE hotel_room_work ALTER COLUMN worker DROP NOT NULL,
 DROP CONSTRAINT hotel_room_work_state_check,
 ADD CONSTRAINT hotel_room_work_state_check CHECK(state IN ('Assigned','Cleaning','Cleaned','Inspected','Rework','Released')),
 ADD COLUMN inspected_by text,
 ADD COLUMN opened_at timestamptz, ADD COLUMN reassigned_at timestamptz,
 ADD CONSTRAINT worker_for_active_work CHECK (worker IS NOT NULL OR state='Rework');
CREATE TABLE room_turnovers (
 segment text PRIMARY KEY, property_id text NOT NULL, room text NOT NULL,
 opened_at timestamptz NOT NULL, version integer NOT NULL,
 UNIQUE(room,version)
);
CREATE TRIGGER protect_turnovers BEFORE UPDATE OR DELETE ON room_turnovers
 FOR EACH ROW EXECUTE FUNCTION immutable_folio();

CREATE FUNCTION start_room_turnover(segment_id text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE hotel text; target text; closed_at timestamp; opened timestamptz; ver int;
BEGIN
 SELECT r."propertyId",r.id,s."checkedOutAt" INTO STRICT hotel,target,closed_at
 FROM room_stays s JOIN rooms r ON r.id=s."roomId" WHERE s.id=segment_id FOR UPDATE OF r;
 IF closed_at IS NULL OR EXISTS(SELECT FROM room_turnovers WHERE segment=segment_id) THEN RETURN; END IF;
 -- A historical event may never replace a later cycle.
 IF EXISTS(SELECT FROM room_stays WHERE "roomId"=target AND id<>segment_id
    AND ("checkedOutAt" IS NULL OR "checkedOutAt">closed_at)) THEN RETURN; END IF;
 opened:=closed_at AT TIME ZONE 'UTC';
 INSERT INTO hotel_room_work(property_id,room,worker,state,version,updated,opened_at)
 VALUES(hotel,target,NULL,'Rework',1,clock_timestamp(),opened)
 ON CONFLICT(room) DO UPDATE SET worker=NULL,state='Rework',version=hotel_room_work.version+1,
   updated=clock_timestamp(),inspected_by=NULL,opened_at=excluded.opened_at,reassigned_at=NULL
 RETURNING version INTO ver;
 INSERT INTO room_turnovers VALUES(segment_id,hotel,target,opened,ver);
END $$;
CREATE FUNCTION start_vacancy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM start_room_turnover(NEW.id); RETURN NEW; END $$;
CREATE TRIGGER vacancy_work AFTER UPDATE OF "checkedOutAt" ON room_stays
 FOR EACH ROW WHEN (OLD."checkedOutAt" IS NULL AND NEW."checkedOutAt" IS NOT NULL)
 EXECUTE FUNCTION start_vacancy();
-- Recover only missing work from recorded departures. Never reopen an
-- existing assignment or inspection during installation.
SELECT start_room_turnover(e.segment) FROM checkout_events e JOIN room_stays s ON s.id=e.segment
 WHERE NOT EXISTS(SELECT FROM hotel_room_work w WHERE w.room=e.room) ORDER BY e.departed DESC;
COMMIT;
