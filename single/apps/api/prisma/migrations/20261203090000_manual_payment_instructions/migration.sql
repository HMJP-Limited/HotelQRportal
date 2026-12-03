ALTER TABLE "properties" ADD COLUMN "transferAccount" JSONB, ADD COLUMN "posCollection" TEXT CHECK ("posCollection" IN ('at_delivery','at_cashier'));
ALTER TABLE "orders" ADD COLUMN "transferAccount" JSONB, ADD COLUMN "posCollection" TEXT CHECK ("posCollection" IN ('at_delivery','at_cashier'));
