-- Bound event-period scans used by detailed and high-volume reporting.
CREATE INDEX "orders_propertyId_placedAt_idx" ON "orders"("propertyId", "placedAt");
CREATE INDEX "orders_propertyId_deliveredAt_idx" ON "orders"("propertyId", "deliveredAt");
CREATE INDEX "order_items_orderId_idx" ON "order_items"("orderId");
CREATE INDEX "payments_capturedAt_orderId_idx" ON "payments"("capturedAt", "orderId");
CREATE INDEX "pms_postings_createdAt_orderId_idx" ON "pms_postings"("createdAt", "orderId");
CREATE INDEX "firs_invoice_records_createdAt_orderId_idx" ON "firs_invoice_records"("createdAt", "orderId");
