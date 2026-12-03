ALTER TABLE properties ADD COLUMN "outletServiceCharges" JSONB, ADD COLUMN "serviceChargeRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN "serviceChargeIsFixed" BOOLEAN NOT NULL DEFAULT false;
