ALTER TABLE "rooms" ADD COLUMN "wing" TEXT;
ALTER TABLE "rooms" ADD COLUMN "directions" TEXT;
ALTER TABLE "rooms" ADD COLUMN "mapUrl" TEXT;
ALTER TABLE "tables" ADD COLUMN "directions" TEXT;
ALTER TABLE "tables" ADD COLUMN "mapUrl" TEXT;

ALTER TABLE "orders" ADD CONSTRAINT "orders_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_tableId_fkey"
  FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "delivery_exceptions" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "substituteOutletMenuItemId" TEXT,
  "substituteSnapshot" JSONB,
  "adjustmentMinor" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "executionError" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "delivery_exceptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_exceptions_type_check" CHECK ("type" IN ('missing', 'substituted')),
  CONSTRAINT "delivery_exceptions_status_check" CHECK ("status" IN ('pending', 'completed', 'failed')),
  CONSTRAINT "delivery_exceptions_adjustment_check" CHECK ("adjustmentMinor" >= 0),
  CONSTRAINT "delivery_exceptions_substitute_check" CHECK (
    ("type" = 'substituted' AND "substituteOutletMenuItemId" IS NOT NULL AND "substituteSnapshot" IS NOT NULL)
    OR ("type" = 'missing' AND "substituteOutletMenuItemId" IS NULL AND "substituteSnapshot" IS NULL)
  )
);
CREATE UNIQUE INDEX "delivery_exceptions_orderItemId_key" ON "delivery_exceptions"("orderItemId");
CREATE INDEX "delivery_exceptions_orderId_status_idx" ON "delivery_exceptions"("orderId", "status");
ALTER TABLE "delivery_exceptions" ADD CONSTRAINT "delivery_exceptions_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "delivery_exceptions" ADD CONSTRAINT "delivery_exceptions_orderItemId_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "delivery_exceptions" ADD CONSTRAINT "delivery_exceptions_substituteOutletMenuItemId_fkey"
  FOREIGN KEY ("substituteOutletMenuItemId") REFERENCES "outlet_menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
