BEGIN;
CREATE TABLE lodging_reports (
 property_id text NOT NULL, day date NOT NULL, ticket text UNIQUE NOT NULL REFERENCES hotel_requests(id),
 preparer text NOT NULL REFERENCES users(id), reviewer text NOT NULL REFERENCES users(id),
 signed_at timestamptz NOT NULL DEFAULT clock_timestamp(), report jsonb NOT NULL, digest text NOT NULL,
 PRIMARY KEY(property_id,day), FOREIGN KEY(property_id,day) REFERENCES lodging_runs(property_id,day),
 CHECK(preparer<>reviewer AND length(digest)=64)
);
CREATE TRIGGER sealed_report BEFORE UPDATE OR DELETE OR TRUNCATE ON lodging_reports
 FOR EACH STATEMENT EXECUTE FUNCTION immutable_folio();
-- A correction keeps the original service day and a separate open posting day.
CREATE TABLE lodging_adjustments (
 property_id text NOT NULL, original_day date NOT NULL, posting_day date NOT NULL,
 booking text NOT NULL, entry bigint NOT NULL, PRIMARY KEY(property_id,booking,entry),
 FOREIGN KEY(property_id,original_day) REFERENCES lodging_reports(property_id,day),
 FOREIGN KEY(property_id,booking,entry) REFERENCES folio_entries(property_id,booking,id),
 CHECK(posting_day>original_day)
);
CREATE TRIGGER sealed_adjustment BEFORE UPDATE OR DELETE OR TRUNCATE ON lodging_adjustments
 FOR EACH STATEMENT EXECUTE FUNCTION immutable_folio();
CREATE FUNCTION link_closed_night() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO lodging_adjustments
 SELECT NEW.property_id,r.day,d.business_day,NEW.booking,NEW.id
 FROM lodging_reports r JOIN lodging_event_dates d USING(property_id)
 WHERE r.property_id=NEW.property_id AND r.day=NEW.service_day AND d.kind='folio_entries' AND d.event=NEW.id::text;
 RETURN NEW;
END $$;
CREATE TRIGGER track_closed_night AFTER INSERT ON folio_entries FOR EACH ROW
 WHEN (NEW.kind IN ('lodging','reverse')) EXECUTE FUNCTION link_closed_night();
CREATE TRIGGER stamp_company_transfer AFTER INSERT ON store_postings FOR EACH ROW
 WHEN (NEW.event LIKE 'company/%') EXECUTE FUNCTION stamp_lodging_date();
COMMIT;
