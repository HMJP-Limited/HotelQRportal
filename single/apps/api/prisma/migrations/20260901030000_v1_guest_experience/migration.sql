CREATE TABLE "order_reviews" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "guestSessionId" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "feedback" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "order_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE UNIQUE INDEX "order_reviews_orderId_key" ON "order_reviews"("orderId");
CREATE INDEX "order_reviews_guestSessionId_idx" ON "order_reviews"("guestSessionId");
ALTER TABLE "order_reviews" ADD CONSTRAINT "order_reviews_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_reviews" ADD CONSTRAINT "order_reviews_guestSessionId_fkey"
  FOREIGN KEY ("guestSessionId") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "service_requests" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "guestSessionId" TEXT NOT NULL,
  "roomId" TEXT,
  "tableId" TEXT,
  "type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "locationLabel" TEXT NOT NULL,
  "assignedSection" TEXT,
  "assignedStaffId" TEXT,
  "claimedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "service_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_requests_type_check" CHECK ("type" IN ('waiter', 'bill')),
  CONSTRAINT "service_requests_status_check" CHECK ("status" IN ('open', 'claimed', 'completed'))
);

CREATE INDEX "service_requests_outletId_status_createdAt_idx"
  ON "service_requests"("outletId", "status", "createdAt");
CREATE INDEX "service_requests_propertyId_status_idx" ON "service_requests"("propertyId", "status");
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_guestSessionId_fkey"
  FOREIGN KEY ("guestSessionId") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
