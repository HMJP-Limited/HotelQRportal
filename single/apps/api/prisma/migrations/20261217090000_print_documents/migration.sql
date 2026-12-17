ALTER TABLE "properties" ADD COLUMN "receiptRegistration" TEXT;
ALTER TABLE "orders" ADD COLUMN "appliedVatRate" TEXT;
ALTER TABLE "payments" ADD COLUMN "paidAt" TIMESTAMP(3), ADD COLUMN "cardLastFour" TEXT CHECK ("cardLastFour" ~ '^[0-9]{4}$');
ALTER TABLE "room_stays" ADD COLUMN "stayCharges" JSONB;
