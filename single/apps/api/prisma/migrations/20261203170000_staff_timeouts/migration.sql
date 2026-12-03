ALTER TABLE "properties" ADD COLUMN "staffTimeoutPolicy" JSONB, ADD COLUMN "staffTimeoutRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "staff_refresh_sessions" ADD COLUMN "idleMinutes" INTEGER, ADD COLUMN "idleUntil" TIMESTAMP(3);
