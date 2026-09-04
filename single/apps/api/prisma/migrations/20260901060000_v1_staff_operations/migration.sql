CREATE TABLE "staff_shifts" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "section" TEXT,
  "floor" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "notes" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "staff_shifts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_shifts_time_check" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "staff_shifts_role_check" CHECK ("role" IN ('manager', 'kitchen', 'runner', 'front_desk')),
  CONSTRAINT "staff_shifts_status_check" CHECK ("status" IN ('scheduled', 'completed', 'cancelled'))
);

CREATE INDEX "staff_shifts_propertyId_startsAt_endsAt_idx"
  ON "staff_shifts"("propertyId", "startsAt", "endsAt");
CREATE INDEX "staff_shifts_userId_startsAt_endsAt_idx"
  ON "staff_shifts"("userId", "startsAt", "endsAt");

ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
