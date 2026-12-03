BEGIN;
ALTER TABLE room_stays ADD COLUMN "canCharge" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "folioGroupId" TEXT REFERENCES room_stays(id) ON DELETE RESTRICT;
CREATE INDEX "room_stays_folioGroupId_idx" ON room_stays ("folioGroupId");
COMMIT;
