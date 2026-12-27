CREATE TABLE breakfast_policy (
  "propertyId" text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  settings jsonb NOT NULL CHECK(jsonb_typeof(settings) = 'object'),
  "updatedBy" text NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE breakfast_close (
  "propertyId" text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  "serviceDate" date NOT NULL,
  "closedBy" text NOT NULL,
  "closedAt" timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL,
  PRIMARY KEY ("propertyId","serviceDate")
);
