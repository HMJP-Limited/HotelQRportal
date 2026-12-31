BEGIN;
-- Operational folio subledger. Only the existing store postings recognise cash and revenue.
CREATE TABLE folio_entries (
 property_id text NOT NULL, booking text NOT NULL, id bigint GENERATED ALWAYS AS IDENTITY,
 kind text NOT NULL CHECK(kind IN ('advance','import','refund','allocate','release','lodging','reverse','extra','settle')),
 amount bigint NOT NULL CHECK(amount BETWEEN -2147483647 AND 2147483647 AND amount<>0),
 currency text NOT NULL CHECK(length(currency)=3), service_day date NOT NULL,
 source text NOT NULL CHECK(length(source)>0), actor text NOT NULL,
 parent bigint, stay text, created timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(property_id,booking,id), UNIQUE(property_id,source),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id),
 FOREIGN KEY(property_id,booking,parent) REFERENCES folio_entries(property_id,booking,id),
 FOREIGN KEY(property_id,stay) REFERENCES stay_headers(property_id,id),
 CHECK(stay IS NULL OR stay=booking),
 CHECK((kind IN ('refund','release','reverse'))=(amount<0)),
 CHECK((kind IN ('refund','allocate','release','reverse'))=(parent IS NOT NULL)),
 CHECK((kind IN ('advance','import','refund'))=(stay IS NULL))
);
CREATE UNIQUE INDEX folio_one_disposition ON folio_entries(property_id,booking,parent,kind) WHERE kind IN ('allocate','release','reverse');
CREATE INDEX folio_service ON folio_entries(property_id,booking,service_day,kind);
CREATE TABLE folio_actions (
 property_id text NOT NULL,booking text NOT NULL,id text NOT NULL,actor text NOT NULL,
 request jsonb NOT NULL,result jsonb NOT NULL,created timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(property_id,id), FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE INDEX folio_activity ON folio_actions(property_id,booking,created);
CREATE FUNCTION immutable_folio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Append a linked correction instead of editing a folio record';END $$;
CREATE TRIGGER protect_folio_entry BEFORE UPDATE OR DELETE ON folio_entries FOR EACH ROW EXECUTE FUNCTION immutable_folio();
CREATE TRIGGER protect_folio_action BEFORE UPDATE OR DELETE ON folio_actions FOR EACH ROW EXECUTE FUNCTION immutable_folio();
COMMIT;
