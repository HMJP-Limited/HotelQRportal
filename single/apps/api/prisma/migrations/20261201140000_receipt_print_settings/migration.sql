-- Receipt settings are independent from QR artwork, staff cards and report output.
ALTER TABLE "properties"
  ADD COLUMN "receiptPrintDesign" TEXT NOT NULL DEFAULT 'classic',
  ADD COLUMN "receiptPrintPaper" TEXT NOT NULL DEFAULT 'a4',
  ADD COLUMN "receiptPrintMarginMm" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "receiptPrintRevision" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_receipt_design_check"
    CHECK ("receiptPrintDesign" IN ('classic', 'signature', 'minimal', 'ledger', 'compact', 'heritage')),
  ADD CONSTRAINT "properties_receipt_paper_check"
    CHECK ("receiptPrintPaper" IN ('58mm', '76mm', '80mm', 'a5', 'a4', 'letter')),
  ADD CONSTRAINT "properties_receipt_margin_check"
    CHECK ("receiptPrintMarginMm" BETWEEN 2 AND 6),
  ADD CONSTRAINT "properties_receipt_revision_check"
    CHECK ("receiptPrintRevision" >= 0);
