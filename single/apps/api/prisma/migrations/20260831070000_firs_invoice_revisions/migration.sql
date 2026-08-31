ALTER TABLE "orders"
  ADD COLUMN "financialRevision" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "firs_invoice_records"
  ADD COLUMN "invoiceRevision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "payload" JSONB;

CREATE INDEX "firs_invoice_records_orderId_invoiceRevision_idx"
  ON "firs_invoice_records"("orderId", "invoiceRevision");
