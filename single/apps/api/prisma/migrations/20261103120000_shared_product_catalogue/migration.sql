-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "alcoholic" BOOLEAN,
ADD COLUMN     "basePriceMinor" INTEGER,
ADD COLUMN     "brand" TEXT,
ADD COLUMN     "catalogManaged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "catalogOutletId" TEXT,
ADD COLUMN     "imageSourceUrl" TEXT,
ADD COLUMN     "kitchenStation" TEXT NOT NULL DEFAULT 'general',
ADD COLUMN     "packageSize" TEXT,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sourceData" JSONB,
ADD COLUMN     "stockTracked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "stockUnit" TEXT NOT NULL DEFAULT 'unit';

-- AlterTable
ALTER TABLE "outlet_menu_items" ADD COLUMN     "priceOverrideMinor" INTEGER,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stockMode" TEXT NOT NULL DEFAULT 'shared';

-- CreateTable
CREATE TABLE "stock_balances" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "locationKey" TEXT NOT NULL DEFAULT 'shared',
    "onHand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "balanceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reservedDelta" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "eventKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "balanceId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_images" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_balances_propertyId_idx" ON "stock_balances"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_balances_menuItemId_locationKey_key" ON "stock_balances"("menuItemId", "locationKey");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_eventKey_key" ON "stock_movements"("eventKey");

-- CreateIndex
CREATE INDEX "stock_movements_propertyId_balanceId_createdAt_idx" ON "stock_movements"("propertyId", "balanceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "stock_reservations_orderItemId_key" ON "stock_reservations"("orderItemId");

-- CreateIndex
CREATE INDEX "stock_reservations_propertyId_orderId_idx" ON "stock_reservations"("propertyId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "product_images_menuItemId_key" ON "product_images"("menuItemId");

-- CreateIndex
CREATE INDEX "product_images_propertyId_idx" ON "product_images"("propertyId");

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_balanceId_fkey" FOREIGN KEY ("balanceId") REFERENCES "stock_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_balanceId_fkey" FOREIGN KEY ("balanceId") REFERENCES "stock_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Stock quantities and reservations must remain valid across every writer.
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balance_nonnegative" CHECK ("onHand" >= 0 AND "reserved" >= 0 AND "reserved" <= "onHand");
ALTER TABLE "outlet_menu_items" ADD CONSTRAINT "stock_mode_valid" CHECK ("stockMode" IN ('shared', 'outlet'));
ALTER TABLE "stock_reservations" ADD CONSTRAINT "reservation_valid" CHECK ("quantity" > 0 AND "status" IN ('reserved', 'fulfilled', 'released'));
CREATE FUNCTION prevent_stock_movement_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Stock movements are append-only'; END; $$;
CREATE TRIGGER stock_movements_append_only BEFORE UPDATE OR DELETE ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION prevent_stock_movement_change();

ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
