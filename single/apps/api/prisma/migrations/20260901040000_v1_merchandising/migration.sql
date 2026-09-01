CREATE TABLE "promotions" (
  "id" TEXT NOT NULL,
  "outletMenuItemId" TEXT NOT NULL,
  "nameI18n" JSONB NOT NULL,
  "priceMinor" INTEGER NOT NULL,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "daysOfWeek" INTEGER[] NOT NULL,
  "dailyStart" TEXT,
  "dailyEnd" TEXT,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "promotions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "promotions_price_check" CHECK ("priceMinor" >= 0),
  CONSTRAINT "promotions_days_check" CHECK ("daysOfWeek" <@ ARRAY[0,1,2,3,4,5,6]),
  CONSTRAINT "promotions_daily_pair_check" CHECK (("dailyStart" IS NULL) = ("dailyEnd" IS NULL)),
  CONSTRAINT "promotions_daily_start_check" CHECK ("dailyStart" IS NULL OR "dailyStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "promotions_daily_end_check" CHECK ("dailyEnd" IS NULL OR "dailyEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "promotions_range_check" CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "startsAt" < "endsAt")
);
CREATE INDEX "promotions_outletMenuItemId_isActive_startsAt_endsAt_idx"
  ON "promotions"("outletMenuItemId", "isActive", "startsAt", "endsAt");
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_outletMenuItemId_fkey"
  FOREIGN KEY ("outletMenuItemId") REFERENCES "outlet_menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "menu_recommendations" (
  "id" TEXT NOT NULL,
  "sourceOutletMenuItemId" TEXT NOT NULL,
  "targetOutletMenuItemId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "menu_recommendations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "menu_recommendations_type_check" CHECK ("type" IN ('upsell', 'cross_sell')),
  CONSTRAINT "menu_recommendations_distinct_check" CHECK ("sourceOutletMenuItemId" <> "targetOutletMenuItemId")
);
CREATE UNIQUE INDEX "menu_recommendations_sourceOutletMenuItemId_targetOutletMenuItemId_type_key"
  ON "menu_recommendations"("sourceOutletMenuItemId", "targetOutletMenuItemId", "type");
CREATE INDEX "menu_recommendations_targetOutletMenuItemId_idx"
  ON "menu_recommendations"("targetOutletMenuItemId");
ALTER TABLE "menu_recommendations" ADD CONSTRAINT "menu_recommendations_sourceOutletMenuItemId_fkey"
  FOREIGN KEY ("sourceOutletMenuItemId") REFERENCES "outlet_menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "menu_recommendations" ADD CONSTRAINT "menu_recommendations_targetOutletMenuItemId_fkey"
  FOREIGN KEY ("targetOutletMenuItemId") REFERENCES "outlet_menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
