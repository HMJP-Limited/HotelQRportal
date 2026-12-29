-- Private records must never enter general Hotel Controls reports or exports.
CREATE TABLE workforce_records (
 property_id text NOT NULL REFERENCES properties(id),
 id text NOT NULL, kind text NOT NULL, author text NOT NULL,
 sealed text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 decision text CHECK (decision IN ('Approved','Declined')),
 reviewer text, reason text, decided timestamptz,
 PRIMARY KEY(property_id,id),
 CHECK (reviewer IS DISTINCT FROM author),
 CHECK ((decision IS NULL) = (reviewer IS NULL))
);
CREATE INDEX workforce_kind ON workforce_records (property_id,kind,created);
CREATE TABLE workforce_access (
 property_id text NOT NULL REFERENCES properties(id),
 actor text NOT NULL, action text NOT NULL, recorded timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workforce_access_date ON workforce_access (property_id,recorded);
