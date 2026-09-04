ALTER TABLE "service_requests"
  ADD COLUMN "details" TEXT,
  ADD COLUMN "quantity" INTEGER,
  ADD COLUMN "requestedFor" TIMESTAMP(3);

ALTER TABLE "service_requests" DROP CONSTRAINT "service_requests_type_check";
ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_type_check"
  CHECK ("type" IN ('waiter', 'bill', 'housekeeping', 'towels', 'concierge', 'spa'));

ALTER TABLE "service_requests"
  ADD CONSTRAINT "service_requests_quantity_check"
  CHECK ("quantity" IS NULL OR ("quantity" BETWEEN 1 AND 10));

CREATE INDEX "service_requests_propertyId_type_status_idx"
  ON "service_requests"("propertyId", "type", "status");
