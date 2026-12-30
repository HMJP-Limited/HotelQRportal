-- An admission allocation remains exclusive until replay or explicit reconciliation.
CREATE TABLE reception_events (
 property_id text NOT NULL REFERENCES properties(id),
 id text NOT NULL, actor text NOT NULL, kind text NOT NULL, booking text,
 station text, digest text NOT NULL, details jsonb NOT NULL,
 recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(property_id,id)
);
CREATE INDEX reception_history ON reception_events(property_id,booking,recorded DESC);
CREATE TABLE reception_allocations (
 property_id text NOT NULL, permit text NOT NULL, booking text NOT NULL, room text NOT NULL,
 PRIMARY KEY(property_id,permit), UNIQUE(property_id,booking), UNIQUE(property_id,room),
 FOREIGN KEY(property_id,permit) REFERENCES reception_events(property_id,id)
);
