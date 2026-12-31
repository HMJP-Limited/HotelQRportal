-- Immutable delivery receipts prevent late gateway retries from opening a new shift.
CREATE TABLE workforce_clock_events (
 property_id text NOT NULL REFERENCES properties(id),
 id text NOT NULL,
 digest text NOT NULL,
 received timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (property_id,id)
);
