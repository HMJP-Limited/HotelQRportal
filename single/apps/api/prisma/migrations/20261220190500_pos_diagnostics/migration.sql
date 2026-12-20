CREATE TABLE pos_update_traces (
 "propertyId" text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 "deviceId" text NOT NULL REFERENCES staff_devices(id) ON DELETE CASCADE,
 id uuid NOT NULL, "receivedAt" timestamptz NOT NULL DEFAULT now(),
 report jsonb NOT NULL CHECK (octet_length(report::text) <= 24576),
 PRIMARY KEY ("deviceId", id)
);
CREATE INDEX pos_traces_terminal ON pos_update_traces ("propertyId","deviceId","receivedAt" DESC);
CREATE INDEX pos_traces_expiry ON pos_update_traces ("receivedAt");
CREATE TABLE pos_diagnostic_requests (
 "propertyId" text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 "deviceId" text PRIMARY KEY REFERENCES staff_devices(id) ON DELETE CASCADE,
 id uuid NOT NULL, "requestedAt" timestamptz NOT NULL DEFAULT now()
);
