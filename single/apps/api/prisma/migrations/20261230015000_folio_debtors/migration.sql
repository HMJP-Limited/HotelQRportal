BEGIN;
CREATE TABLE reception_credit (
 property_id text NOT NULL, booking text NOT NULL, id text NOT NULL, company text NOT NULL,
 guest text NOT NULL, service text NOT NULL CHECK(service IN ('lodging','extras','outlets')),
 amount int NOT NULL CHECK(amount>0), requester text NOT NULL, reviewer text,
 state text NOT NULL CHECK(state IN ('reserved','approved','released','issued')),
 exception boolean NOT NULL, terms jsonb NOT NULL,
 PRIMARY KEY(property_id,id),FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id),
 CHECK(reviewer IS NULL OR reviewer<>requester),
 CHECK(state NOT IN ('approved','issued') OR reviewer IS NOT NULL)
);
CREATE INDEX reception_exposure ON reception_credit(property_id,company,state);
CREATE INDEX reception_stay_credit ON reception_credit(property_id,booking,state);
CREATE TABLE reception_series(property_id text NOT NULL REFERENCES properties(id),series text NOT NULL,n bigint NOT NULL,PRIMARY KEY(property_id,series));
CREATE TABLE reception_fiscal(
 property_id text NOT NULL, number text NOT NULL, source text NOT NULL, booking text NOT NULL,
 original text, amount int NOT NULL CHECK(amount>0), tax int NOT NULL CHECK(tax>=0), fee int NOT NULL CHECK(fee>=0),
 snapshot jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,number),UNIQUE(property_id,source),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id),
 FOREIGN KEY(property_id,original) REFERENCES reception_fiscal(property_id,number)
);
CREATE TRIGGER protect_reception_fiscal BEFORE UPDATE OR DELETE ON reception_fiscal FOR EACH ROW EXECUTE FUNCTION immutable_folio();
COMMIT;
