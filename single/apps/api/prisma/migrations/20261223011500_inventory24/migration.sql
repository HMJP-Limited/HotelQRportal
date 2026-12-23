BEGIN;

-- Split settlements preserve both the original capture and each bank allocation.
CREATE TABLE store_settlements24 (
 property_id text NOT NULL REFERENCES properties(id),
 document text NOT NULL REFERENCES store_documents(id),
 reference text NOT NULL,
 payment text NOT NULL REFERENCES payments(id),
 amount integer NOT NULL CHECK(amount <> 0),
 PRIMARY KEY(property_id,reference,payment)
);
CREATE INDEX store_allocations24 ON store_settlements24(payment);

-- Immutable transaction detail at close, including external sales and receipts.
CREATE TABLE store_closed24 (
 document text NOT NULL REFERENCES store_documents(id),
 property_id text NOT NULL REFERENCES properties(id),
 location text, created timestamptz NOT NULL, event text NOT NULL,
 reference text, debit text NOT NULL, credit text NOT NULL, amount numeric NOT NULL
);
CREATE INDEX store_period_activity24 ON store_closed24(property_id,document,created);
CREATE INDEX store_location_movements24 ON store_journal(property_id,location,seq DESC);
CREATE INDEX store_shifts24 ON store_documents(property_id,source,kind,state) WHERE kind='Roster';
-- Preserve the last approved snapshot. Older closes made before 2.4 have no snapshot.
CREATE VIEW store_effective24 AS
WITH last_close AS (
 SELECT DISTINCT ON (s.property_id) s.property_id,s.document,
 ((s.through_day+1)::timestamp AT TIME ZONE p."timeZone") AS until_at
 FROM store_periods22 s JOIN properties p ON p.id=s.property_id
 WHERE s.opened_by IS NULL AND EXISTS(SELECT FROM store_closed24 f WHERE f.document=s.document)
 ORDER BY s.property_id,s.through_day DESC
)
SELECT e.* FROM store_ledger23 e LEFT JOIN last_close l ON l.property_id=e.property_id
 WHERE l.document IS NULL OR e.created>=l.until_at
UNION ALL
SELECT f.property_id,f.location,f.created,f.reference,f.debit,f.credit,f.amount,f.event
 FROM store_closed24 f JOIN last_close l ON f.document=l.document;
COMMIT;
