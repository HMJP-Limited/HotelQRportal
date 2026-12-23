CREATE TABLE "order_attributions" (
  "orderId" TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "propertyId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "version" INTEGER NOT NULL CHECK ("version" > 0)
);
CREATE INDEX "order_attributions_propertyId_staffId_idx" ON "order_attributions"("propertyId","staffId");
