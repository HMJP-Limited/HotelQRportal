BEGIN;

-- Supplemental duties remain tied to the original assignment. Removing an assignment
-- immediately ends the duty, even when the employee is subsequently rehired.
CREATE TABLE hotel_duties (
 property_id text NOT NULL REFERENCES properties(id),
 assignment text NOT NULL REFERENCES role_assignments(id) ON DELETE CASCADE,
 duty text NOT NULL CHECK(duty IN ('HR','Payroll','Housekeeping','Inspector','Auditor')),
 PRIMARY KEY(property_id,assignment,duty)
);
CREATE TABLE hotel_controls (
 property_id text NOT NULL REFERENCES properties(id), id text NOT NULL,
 kind text NOT NULL, code text NOT NULL, data jsonb NOT NULL, revision integer NOT NULL DEFAULT 1,
 author text NOT NULL REFERENCES users(id), updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,kind,code), UNIQUE(property_id,id)
);
CREATE TABLE hotel_requests (
 property_id text NOT NULL REFERENCES properties(id), id text PRIMARY KEY,
 kind text NOT NULL, data jsonb NOT NULL, note text NOT NULL,
 author text NOT NULL REFERENCES users(id), created timestamptz NOT NULL DEFAULT now(),
 due timestamptz NOT NULL, policy jsonb NOT NULL,
 state text NOT NULL CHECK(state IN ('Pending','Endorsed','Approved','Rejected','Withdrawn')),
 endorser text REFERENCES users(id), reviewer text REFERENCES users(id),
 decision text, decided timestamptz,
 CHECK(author<>endorser AND author<>reviewer AND reviewer<>endorser)
);
CREATE INDEX hotel_requests_queue ON hotel_requests(property_id,kind,state,created);
CREATE TABLE hotel_bookings (
 property_id text NOT NULL REFERENCES properties(id), id text PRIMARY KEY, room text NOT NULL REFERENCES rooms(id),
 reference text NOT NULL, arrival date NOT NULL, departure date NOT NULL, plan text NOT NULL,
 nightly integer NOT NULL CHECK(nightly>0), state text NOT NULL CHECK(state IN ('Held','Confirmed','Cancelled','Expired')),
 expires timestamptz, deposit bigint NOT NULL DEFAULT 0 CHECK(deposit>=0),
 CHECK(departure>arrival), UNIQUE(property_id,reference), UNIQUE(property_id,id)
);
-- One row per occupied night, exclusive of departure day. Enforces availability even
-- if another worker books simultaneously. Expired holds are released on the next write.
CREATE TABLE hotel_nights (
 property_id text NOT NULL, room text NOT NULL, night date NOT NULL, booking text NOT NULL,
 PRIMARY KEY(room,night), FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE INDEX hotel_night_booking ON hotel_nights(booking);
CREATE TABLE hotel_room_work (
 property_id text NOT NULL REFERENCES properties(id), room text PRIMARY KEY REFERENCES rooms(id),
 worker text NOT NULL REFERENCES users(id), state text NOT NULL CHECK(state IN ('Assigned','Cleaned','Rework','Released')),
 version integer NOT NULL, updated timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hotel_evidence (
 property_id text NOT NULL REFERENCES properties(id), id text NOT NULL,
 actor text NOT NULL REFERENCES users(id), operation text NOT NULL,
 request jsonb NOT NULL, result jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,id)
);
CREATE INDEX hotel_evidence_history ON hotel_evidence(property_id,created);
CREATE FUNCTION hotel_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Hotel control evidence is append-only'; END $$;
CREATE TRIGGER hotel_evidence_guard BEFORE UPDATE OR DELETE OR TRUNCATE ON hotel_evidence
 FOR EACH STATEMENT EXECUTE FUNCTION hotel_evidence_guard();

-- Compare the last frozen statement to its operational sources. Late entries are
-- visible to Finance without changing any closed statement or blocking guest service.
CREATE VIEW hotel_close_drift AS
WITH cutoff AS (
 SELECT DISTINCT ON (s.property_id) s.property_id,s.document,s.through_day,
 (s.through_day+1)::timestamp AT TIME ZONE p."timeZone" AS until_at
 FROM store_periods22 s JOIN properties p ON p.id=s.property_id
 WHERE opened_by IS NULL AND EXISTS(SELECT FROM store_closed24 d WHERE d.document=s.document)
 ORDER BY s.property_id,s.through_day DESC
), frozen AS (
 SELECT e.property_id,e.event,e.location,e.created,e.reference,e.debit,e.credit,e.amount
 FROM store_closed24 e JOIN cutoff s ON s.property_id=e.property_id AND s.document=e.document
), actual AS (
 SELECT e.property_id,e.event,e.location,e.created,e.reference,e.debit,e.credit,e.amount
 FROM store_ledger23 e JOIN cutoff s ON s.property_id=e.property_id AND e.created<s.until_at
)
SELECT coalesce(a.property_id,f.property_id) property_id,coalesce(a.event,f.event) event,
 to_jsonb(f) previous,to_jsonb(a) current_entry
FROM frozen f FULL JOIN actual a USING(property_id,event)
WHERE to_jsonb(f) IS DISTINCT FROM to_jsonb(a);
COMMIT;
