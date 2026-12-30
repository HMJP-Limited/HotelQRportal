BEGIN;
CREATE FUNCTION lodging_date_at(instant timestamptz, cutoff time) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT ((instant AT TIME ZONE 'Africa/Lagos') - (cutoff - time '00:00'))::date
$$;

CREATE TABLE lodging_calendar (
 property_id text PRIMARY KEY REFERENCES properties(id), day date NOT NULL,
 cutoff time NOT NULL, automatic boolean NOT NULL, enabled boolean NOT NULL
);
CREATE TABLE lodging_runs (
 property_id text NOT NULL REFERENCES lodging_calendar(property_id), day date NOT NULL,
 started timestamptz NOT NULL DEFAULT clock_timestamp(), origin text NOT NULL CHECK(origin IN ('manual','scheduled')),
 ticket text UNIQUE REFERENCES hotel_requests(id), preparer text REFERENCES users(id), reviewer text REFERENCES users(id),
 approved timestamptz, PRIMARY KEY(property_id,day),
 CHECK ((ticket IS NULL)=(preparer IS NULL)), CHECK ((reviewer IS NULL)=(approved IS NULL)),
 CHECK (reviewer IS NULL OR (preparer IS NOT NULL AND reviewer<>preparer))
);
-- Preserve service dates, posting timestamps and independent outlet days.
CREATE TABLE lodging_event_dates (
 property_id text NOT NULL REFERENCES properties(id), kind text NOT NULL, event text NOT NULL,
 occurred timestamptz NOT NULL, calendar_day date NOT NULL, business_day date NOT NULL,
 PRIMARY KEY(property_id,kind,event),
 CHECK (calendar_day=(occurred AT TIME ZONE 'Africa/Lagos')::date)
);
CREATE INDEX lodging_dates_by_day ON lodging_event_dates(property_id,business_day,kind);
CREATE TRIGGER immutable_lodging_dates BEFORE UPDATE OR DELETE ON lodging_event_dates
 FOR EACH ROW EXECUTE FUNCTION immutable_folio();

CREATE FUNCTION stamp_lodging_date() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE hotel text; ref text; instant timestamptz; business date; source text:=TG_TABLE_NAME;
BEGIN
 IF TG_TABLE_NAME='pms_postings' THEN
   SELECT "propertyId" INTO STRICT hotel FROM orders WHERE id=NEW."orderId";
   ref:='folio/'||NEW.id; instant:=NEW."createdAt" AT TIME ZONE 'UTC'; source:='store_postings';
 ELSE
   hotel:=NEW.property_id;
   IF TG_TABLE_NAME='checkout_events' THEN
     ref:=NEW.segment; instant:=NEW.departed;
   ELSIF TG_TABLE_NAME IN ('store_postings','reception_shift_entries') THEN
     ref:=NEW.event; instant:=NEW.created;
   ELSE
     ref:=NEW.id::text; instant:=NEW.created;
   END IF;
 END IF;
 -- Share the calendar row with other writers, serialise against advancement.
 SELECT day INTO business FROM lodging_calendar WHERE property_id=hotel AND enabled FOR SHARE;
 INSERT INTO lodging_event_dates VALUES(hotel,source,ref,instant,
  (instant AT TIME ZONE 'Africa/Lagos')::date,coalesce(business,(instant AT TIME ZONE 'Africa/Lagos')::date))
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER stamp_room_posting AFTER INSERT ON store_postings FOR EACH ROW
 WHEN (NEW.event LIKE 'reservation/%' OR NEW.event LIKE 'departure/%' OR NEW.event LIKE 'folio/%')
 EXECUTE FUNCTION stamp_lodging_date();
CREATE TRIGGER stamp_pms_posting AFTER INSERT OR UPDATE OF status ON pms_postings FOR EACH ROW
 WHEN (NEW.status='posted') EXECUTE FUNCTION stamp_lodging_date();
CREATE TRIGGER stamp_folio_entry AFTER INSERT ON folio_entries FOR EACH ROW EXECUTE FUNCTION stamp_lodging_date();
CREATE TRIGGER stamp_folio_action AFTER INSERT ON folio_actions FOR EACH ROW EXECUTE FUNCTION stamp_lodging_date();
CREATE TRIGGER stamp_departure AFTER INSERT ON checkout_events FOR EACH ROW EXECUTE FUNCTION stamp_lodging_date();
CREATE TRIGGER stamp_drawer_entry AFTER INSERT ON reception_shift_entries FOR EACH ROW EXECUTE FUNCTION stamp_lodging_date();
COMMIT;
