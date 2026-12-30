BEGIN;
-- The first segment remains the folio root. Do not rewrite stay IDs, posted
-- charges or prior guest records when introducing the permanent stay header.
CREATE TABLE stay_headers (
 id text PRIMARY KEY REFERENCES room_stays(id) ON DELETE CASCADE,
 property_id text NOT NULL REFERENCES properties(id),
 booking text, folio_ref text NOT NULL, business_day date NOT NULL,
 UNIQUE(property_id,booking), UNIQUE(property_id,id),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE FUNCTION capture_stay_root() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."folioGroupId" IS NULL THEN
   INSERT INTO stay_headers(id,property_id,booking,folio_ref,business_day)
   SELECT NEW.id,p.id,CASE WHEN NEW.source='desk_pilot' THEN NEW.id END,
     NEW."folioRef",((NEW."checkedInAt" AT TIME ZONE 'UTC') AT TIME ZONE p."timeZone")::date
   FROM rooms r JOIN properties p ON p.id=r."propertyId" WHERE r.id=NEW."roomId";
 ELSE
   PERFORM 1 FROM stay_headers h JOIN rooms r ON r."propertyId"=h.property_id
     WHERE h.id=NEW."folioGroupId" AND h.folio_ref=NEW."folioRef" AND r.id=NEW."roomId" FOR UPDATE OF h;
   IF NOT FOUND OR EXISTS(SELECT FROM room_stays s WHERE coalesce(s."folioGroupId",s.id)=NEW."folioGroupId" AND s."checkedOutAt" IS NULL AND s.id<>NEW.id)
   THEN RAISE EXCEPTION 'Stay segment is unavailable'; END IF;
 END IF;
 RETURN NEW;
END $$;
LOCK TABLE room_stays IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO stay_headers(id,property_id,booking,folio_ref,business_day)
 SELECT s.id,p.id,b.id,s."folioRef",((s."checkedInAt" AT TIME ZONE 'UTC') AT TIME ZONE p."timeZone")::date
 FROM room_stays s JOIN rooms r ON r.id=s."roomId" JOIN properties p ON p.id=r."propertyId"
 LEFT JOIN hotel_bookings b ON s.source='desk_pilot' AND b.id=s.id AND b.property_id=p.id
 WHERE s."folioGroupId" IS NULL;
CREATE TRIGGER stay_root_insert AFTER INSERT ON room_stays FOR EACH ROW EXECUTE FUNCTION capture_stay_root();
CREATE INDEX stay_root_segments ON room_stays((coalesce("folioGroupId",id)));
CREATE VIEW stay_segments AS
 SELECT h.property_id,h.id AS stay,h.booking,h.business_day,h.folio_ref,s.id AS segment,s."roomId" AS room,
 s."checkedInAt" AS arrived,s."checkedOutAt" AS departed
 FROM stay_headers h JOIN room_stays s ON coalesce(s."folioGroupId",s.id)=h.id;
CREATE VIEW stay_occupants AS
 SELECT h.property_id,h.id AS stay,g.id AS entry,g.guest_id,g.role,g.arrived,g.departed
 FROM stay_headers h JOIN guest_register g ON g.property_id=h.property_id AND g.booking=h.booking
 WHERE g.role IN ('Lead','Companion') AND g.arrived IS NOT NULL;
CREATE TABLE stay_documents (
 property_id text NOT NULL, stay text NOT NULL, segment text NOT NULL REFERENCES room_stays(id),
 kind text NOT NULL CHECK(kind IN ('card','key')), copy integer NOT NULL CHECK(copy>=0),
 id text NOT NULL, actor text NOT NULL, reason text, issued timestamptz NOT NULL DEFAULT clock_timestamp(),
 policy_revision integer NOT NULL,
 PRIMARY KEY(property_id,id), UNIQUE(stay,kind,copy),
 FOREIGN KEY(property_id,stay) REFERENCES stay_headers(property_id,id)
);
COMMIT;
