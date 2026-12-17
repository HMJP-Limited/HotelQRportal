BEGIN;
CREATE TABLE pos_day_rules (
 "outletId" TEXT PRIMARY KEY REFERENCES outlets(id) ON DELETE CASCADE,
 "propertyId" TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 "actorId" TEXT NOT NULL,
 "startTime" TEXT NOT NULL CHECK ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 "floatMinor" INTEGER NOT NULL CHECK ("floatMinor" >= 0),
 enabled BOOLEAN NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE pos_closeouts (
 id TEXT PRIMARY KEY,
 "propertyId" TEXT NOT NULL,
 "outletId" TEXT NOT NULL,
 "cashierId" TEXT,
 kind TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 snapshot JSONB NOT NULL
);
CREATE INDEX pos_closeouts_lookup ON pos_closeouts ("propertyId","outletId","createdAt");
COMMIT;
