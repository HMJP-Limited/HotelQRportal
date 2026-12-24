ALTER TABLE "guest_sessions" ADD COLUMN "orderChannel" TEXT NOT NULL DEFAULT 'guest_qr';
ALTER TABLE "carts" ADD COLUMN "promoCode" TEXT;

CREATE TABLE "promo_campaigns" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "code" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "settings" JSONB NOT NULL,
  "uses" INTEGER NOT NULL DEFAULT 0 CHECK ("uses" >= 0),
  "spentMinor" BIGINT NOT NULL DEFAULT 0 CHECK ("spentMinor" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "promo_campaigns_propertyId_code_key" ON "promo_campaigns"("propertyId","code");
CREATE INDEX "promo_campaigns_propertyId_enabled_idx" ON "promo_campaigns"("propertyId","enabled");

CREATE TABLE "promo_redemptions" (
  "orderId" TEXT NOT NULL PRIMARY KEY REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "campaignId" TEXT NOT NULL REFERENCES "promo_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "campaignRevision" INTEGER NOT NULL,
  "campaignName" TEXT NOT NULL,
  "codeUsed" BOOLEAN NOT NULL,
  "outletId" TEXT NOT NULL,
  "channel" TEXT NOT NULL CHECK ("channel" IN ('guest_qr','guest_app','staff')),
  "listSubtotalMinor" INTEGER NOT NULL,
  "discountMinor" INTEGER NOT NULL CHECK ("discountMinor" > 0),
  "netSubtotalMinor" INTEGER NOT NULL CHECK ("netSubtotalMinor" >= 0 AND "netSubtotalMinor" = "listSubtotalMinor" - "discountMinor"),
  "currency" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "promo_redemptions_campaignId_createdAt_idx" ON "promo_redemptions"("campaignId","createdAt");

CREATE TABLE "app_order_handoffs" (
  "digest" TEXT NOT NULL PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "app_order_handoffs_expiresAt_idx" ON "app_order_handoffs"("expiresAt");
