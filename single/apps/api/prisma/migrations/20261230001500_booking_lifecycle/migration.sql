BEGIN;
ALTER TABLE hotel_bookings
  DROP CONSTRAINT hotel_bookings_state_check,
  ADD CONSTRAINT hotel_bookings_state_check CHECK (state IN ('Enquiry','Held','Confirmed','Cancelled','Expired','No-show')),
  ADD COLUMN source text NOT NULL DEFAULT 'Legacy',
  ADD COLUMN contact_ref text,
  ADD COLUMN party_size integer CHECK (party_size BETWEEN 1 AND 100),
  ADD COLUMN terms_ref text,
  ADD COLUMN responsible text REFERENCES users(id),
  ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);

CREATE INDEX hotel_booking_requests_pending ON hotel_requests(property_id,(data->>'booking'))
  WHERE kind='Deposit' AND state IN ('Pending','Endorsed');
COMMIT;
