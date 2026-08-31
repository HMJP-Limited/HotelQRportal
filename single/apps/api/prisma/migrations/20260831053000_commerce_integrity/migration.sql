-- Additive M-2 cart/order integrity fields. Existing rows retain their current behavior.
ALTER TABLE "outlets" ADD COLUMN "maxOrderAmount" INTEGER;

ALTER TABLE "cart_items"
  ADD COLUMN "allergenWarnings" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "allergenAcknowledgements" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "orders" ADD COLUMN "idempotencyRequestHash" TEXT;

-- Preserve the newest open cart if historic races created more than one, then
-- make the invariant enforceable by the database (Prisma cannot model partial indexes).
WITH ranked_open_carts AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "guestSessionId" ORDER BY "updatedAt" DESC, "id" DESC
  ) AS position
  FROM "carts"
  WHERE "status" = 'open'
)
UPDATE "carts"
SET "status" = 'superseded'
WHERE "id" IN (SELECT "id" FROM ranked_open_carts WHERE position > 1);

CREATE UNIQUE INDEX "carts_guestSessionId_open_key"
  ON "carts"("guestSessionId") WHERE "status" = 'open';

-- Cart and order snapshots still reference the concrete outlet-menu binding.
ALTER TABLE "carts"
  ADD CONSTRAINT "carts_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "outlets"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cart_items"
  ADD CONSTRAINT "cart_items_outletMenuItemId_fkey"
  FOREIGN KEY ("outletMenuItemId") REFERENCES "outlet_menu_items"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_outletMenuItemId_fkey"
  FOREIGN KEY ("outletMenuItemId") REFERENCES "outlet_menu_items"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Consent is an append-only register. The prior unique key collapsed history into one row.
DROP INDEX "consent_records_guestSessionId_scope_key";
CREATE INDEX "consent_records_guestSessionId_scope_createdAt_idx"
  ON "consent_records"("guestSessionId", "scope", "createdAt");

CREATE TABLE "idempotency_records" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "resourceType" TEXT,
  "resourceId" TEXT,
  "response" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "idempotency_records_scope_key_key"
  ON "idempotency_records"("scope", "key");
CREATE INDEX "idempotency_records_expiresAt_idx" ON "idempotency_records"("expiresAt");
