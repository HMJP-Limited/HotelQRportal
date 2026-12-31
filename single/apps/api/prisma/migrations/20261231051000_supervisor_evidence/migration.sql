CREATE TABLE supervisor_evidence (
 id text PRIMARY KEY,
 property text NOT NULL REFERENCES properties(id),
 actor text NOT NULL REFERENCES users(id),
 kind text NOT NULL CHECK(kind IN ('round','witness','exception')),
 reference text NOT NULL,
 recorded timestamptz NOT NULL DEFAULT now(),
 details jsonb NOT NULL,
 issue text REFERENCES operations_cases(id),
 UNIQUE(property,kind,reference)
);
CREATE INDEX supervisor_evidence_calendar ON supervisor_evidence(property,recorded DESC);
