CREATE TABLE "mobile_alert_reads" (
  "userId" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "outletId" text NOT NULL REFERENCES "outlets"("id") ON DELETE CASCADE,
  "orderId" text NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "seenAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId","outletId","kind","orderId")
);
CREATE INDEX "mobile_alert_reads_orderId_idx" ON "mobile_alert_reads" ("orderId");
CREATE INDEX "mobile_alert_reads_outletId_idx" ON "mobile_alert_reads" ("outletId");
