BEGIN;
-- Null preserves the original nightly x nights contract without rewriting bookings.
ALTER TABLE hotel_bookings ADD COLUMN price_snapshot jsonb;
CREATE TABLE booking_concessions (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
 booking text NOT NULL, revision integer NOT NULL, proposal jsonb NOT NULL,
 reason text NOT NULL, requester text NOT NULL REFERENCES users(id),
 reviewer text REFERENCES users(id), decision text CHECK(decision IN ('Approve','Reject')),
 review_reason text, created timestamptz NOT NULL DEFAULT now(), reviewed timestamptz,
 CHECK(requester<>reviewer)
);
CREATE UNIQUE INDEX booking_concession_pending ON booking_concessions(property_id,booking,revision)
 WHERE decision IS NULL;
COMMIT;
