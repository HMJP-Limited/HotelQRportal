-- Sprint M-1 catalog invariants and stable QR resolution records.

CREATE TABLE "qr_tokens" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "roomId" TEXT,
    "tableId" TEXT,
    "publicRef" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "placement" TEXT NOT NULL DEFAULT 'table_tent',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotatedFromId" TEXT,
    "rotatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "qr_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qr_tokens_destination_check" CHECK (NOT ("roomId" IS NOT NULL AND "tableId" IS NOT NULL)),
    CONSTRAINT "qr_tokens_status_check" CHECK ("status" IN ('active', 'rotated', 'revoked')),
    CONSTRAINT "qr_tokens_placement_check" CHECK ("placement" IN ('nightstand', 'desk', 'bathroom', 'table_tent'))
);

CREATE UNIQUE INDEX "qr_tokens_tokenHash_key" ON "qr_tokens"("tokenHash");
CREATE INDEX "qr_tokens_publicRef_status_idx" ON "qr_tokens"("publicRef", "status");
CREATE INDEX "qr_tokens_outletId_status_idx" ON "qr_tokens"("outletId", "status");
CREATE UNIQUE INDEX "qr_tokens_one_active_public_ref_idx"
    ON "qr_tokens"("publicRef") WHERE "status" = 'active';

CREATE UNIQUE INDEX "rooms_propertyId_number_key" ON "rooms"("propertyId", "number");
CREATE UNIQUE INDEX "tables_outletId_label_key" ON "tables"("outletId", "label");
CREATE UNIQUE INDEX "menu_items_propertyId_sku_key" ON "menu_items"("propertyId", "sku");
CREATE UNIQUE INDEX "menu_item_translations_menuItemId_language_version_key"
    ON "menu_item_translations"("menuItemId", "language", "version");
CREATE UNIQUE INDEX "outlet_menu_items_outletId_menuItemId_key"
    ON "outlet_menu_items"("outletId", "menuItemId");
CREATE UNIQUE INDEX "carts_one_open_per_guest_session_idx"
    ON "carts"("guestSessionId") WHERE "status" = 'open';

ALTER TABLE "qr_tokens"
    ADD CONSTRAINT "qr_tokens_outletId_fkey"
    FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qr_tokens"
    ADD CONSTRAINT "qr_tokens_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qr_tokens"
    ADD CONSTRAINT "qr_tokens_tableId_fkey"
    FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qr_tokens"
    ADD CONSTRAINT "qr_tokens_rotatedFromId_fkey"
    FOREIGN KEY ("rotatedFromId") REFERENCES "qr_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;
