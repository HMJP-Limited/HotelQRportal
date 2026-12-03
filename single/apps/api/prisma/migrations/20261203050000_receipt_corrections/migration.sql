BEGIN;
ALTER TABLE manager_action_requests
 ADD COLUMN "correctionLineId" TEXT REFERENCES order_items(id) ON DELETE RESTRICT,
 ADD COLUMN "stockDisposition" TEXT CHECK ("stockDisposition" IN ('return','discard','none'));
CREATE UNIQUE INDEX manager_actions_live_line ON manager_action_requests ("correctionLineId")
 WHERE "correctionLineId" IS NOT NULL AND status IN ('pending','approved','executing','completed','failed');
COMMIT;
