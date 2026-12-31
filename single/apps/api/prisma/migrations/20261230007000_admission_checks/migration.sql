CREATE TABLE booking_admission_reviews (
 property_id text NOT NULL, booking text NOT NULL, id text NOT NULL, room text NOT NULL,
 actor text NOT NULL, fingerprint text NOT NULL, decision text NOT NULL CHECK(decision IN ('Wait','Approve')),
 evidence text NOT NULL, consent text, credit integer NOT NULL CHECK(credit>=0),
 recorded timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
 PRIMARY KEY(property_id,id),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE INDEX admission_review_latest ON booking_admission_reviews(property_id,booking,recorded DESC);
