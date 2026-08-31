CREATE TABLE "room_stays" (
  "id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "guestNameDigest" TEXT NOT NULL,
  "folioRef" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'local_ledger',
  "checkedInAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkedOutAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "room_stays_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "room_stays_roomId_checkedOutAt_idx" ON "room_stays"("roomId", "checkedOutAt");
CREATE UNIQUE INDEX "room_stays_roomId_active_key"
  ON "room_stays"("roomId") WHERE "checkedOutAt" IS NULL;
ALTER TABLE "room_stays"
  ADD CONSTRAINT "room_stays_roomId_fkey" FOREIGN KEY ("roomId")
  REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders"
  ADD COLUMN "roomStayId" TEXT,
  ADD COLUMN "invoiceType" TEXT NOT NULL DEFAULT 'b2c',
  ADD COLUMN "buyerTin" TEXT,
  ADD COLUMN "buyerName" TEXT;
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_roomStayId_fkey" FOREIGN KEY ("roomStayId")
  REFERENCES "room_stays"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pms_postings" ADD COLUMN "nextAttemptAt" TIMESTAMP(3);
ALTER TABLE "firs_invoice_records"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "clearanceOverrideAt" TIMESTAMP(3),
  ADD COLUMN "clearanceOverrideBy" TEXT,
  ADD COLUMN "clearanceOverrideReason" TEXT;
