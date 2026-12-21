CREATE TABLE pos_offline_finance (
 id text PRIMARY KEY,
 "propertyId" text NOT NULL REFERENCES properties(id),
 "outletId" text NOT NULL REFERENCES outlets(id),
 "deviceId" text NOT NULL,
 "cashierId" text NOT NULL,
 "businessDate" date NOT NULL,
 "receivedAt" timestamptz NOT NULL DEFAULT now(),
 payload jsonb NOT NULL,
 result jsonb,
 "finalizedAt" timestamptz,
 CHECK (("finalizedAt" IS NULL) = (result IS NULL))
);
CREATE INDEX offline_finance_day ON pos_offline_finance ("propertyId","outletId","businessDate");
