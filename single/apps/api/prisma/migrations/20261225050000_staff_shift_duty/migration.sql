BEGIN;
ALTER TABLE "staff_shifts" ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'roster';
ALTER TABLE "staff_shifts"
  DROP CONSTRAINT "staff_shifts_role_check",
  ADD CONSTRAINT "staff_shifts_origin_check" CHECK ("origin" IN ('roster', 'staff_login')),
  ADD CONSTRAINT "staff_shifts_role_check" CHECK (
    ("origin" = 'staff_login' AND length(trim("role")) > 0)
    OR ("origin" = 'roster' AND "role" IN ('manager', 'kitchen', 'runner', 'front_desk'))
  );
CREATE TABLE "staff_shift_extensions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "properties" ("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "shiftId" TEXT NOT NULL REFERENCES "staff_shifts" ("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "requestedBy" TEXT NOT NULL REFERENCES "users" ("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "baseEnd" TIMESTAMP(3) NOT NULL,
  "requestedEnd" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedBy" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionReason" TEXT,
  CONSTRAINT "staff_shift_extension_time" CHECK ("requestedEnd" > "baseEnd"),
  CONSTRAINT "staff_shift_extension_status" CHECK ("status" IN ('pending', 'approved', 'declined', 'superseded'))
);
CREATE INDEX "shift_extensions_property_status_date" ON "staff_shift_extensions" ("propertyId", "status", "createdAt");
CREATE INDEX "shift_extensions_shift_date" ON "staff_shift_extensions" ("shiftId", "createdAt");
CREATE UNIQUE INDEX "shift_extensions_one_pending" ON "staff_shift_extensions" ("shiftId") WHERE "status" = 'pending';
COMMIT;
