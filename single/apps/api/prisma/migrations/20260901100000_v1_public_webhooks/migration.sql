CREATE TABLE "webhook_subscriptions" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "secretEncrypted" TEXT NOT NULL,
  "events" TEXT[] NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_subscriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_subscriptions_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE
);
CREATE INDEX "webhook_subscriptions_propertyId_status_idx" ON "webhook_subscriptions"("propertyId", "status");

CREATE TABLE "webhook_events" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "aggregateType" TEXT NOT NULL,
  "aggregateId" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "occurredAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_events_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "webhook_events_sourceKey_key" ON "webhook_events"("sourceKey");
CREATE INDEX "webhook_events_propertyId_type_createdAt_idx" ON "webhook_events"("propertyId", "type", "createdAt");

CREATE TABLE "webhook_deliveries" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastStatusCode" INTEGER,
  "lastError" TEXT,
  "nextAttemptAt" TIMESTAMPTZ,
  "deliveredAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_deliveries_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "webhook_subscriptions"("id") ON DELETE CASCADE,
  CONSTRAINT "webhook_deliveries_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "webhook_events"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "webhook_deliveries_subscriptionId_eventId_key" ON "webhook_deliveries"("subscriptionId", "eventId");
CREATE INDEX "webhook_deliveries_status_nextAttemptAt_idx" ON "webhook_deliveries"("status", "nextAttemptAt");

CREATE OR REPLACE FUNCTION hotelqr_order_webhook_outbox() RETURNS trigger AS $$
DECLARE event_type TEXT;
DECLARE event_payload JSONB;
DECLARE property_id TEXT;
BEGIN
  SELECT "propertyId" INTO property_id FROM "orders" WHERE "id" = NEW."orderId";
  event_type := CASE
    WHEN NEW."toStatus" = 'placed' AND (NEW."fromStatus" IS NULL OR NEW."fromStatus" = 'cart_pending') THEN 'order.placed'
    WHEN NEW."toStatus" = 'delivered' AND NEW."fromStatus" IS DISTINCT FROM 'delivered' THEN 'order.delivered'
    ELSE 'order.status_changed'
  END;
  SELECT jsonb_build_object(
    'orderId', o."id", 'orderNumber', o."orderNumber", 'revision', NEW."revision",
    'fromStatus', NEW."fromStatus", 'toStatus', NEW."toStatus",
    'currency', o."currency", 'subtotalMinor', o."subtotalMinor",
    'taxMinor', o."taxMinor", 'serviceChargeMinor', o."serviceChargeMinor",
    'tipMinor', o."tipMinor", 'totalMinor', o."totalMinor"
  ) INTO event_payload FROM "orders" o WHERE o."id" = NEW."orderId";
  INSERT INTO "webhook_events" ("propertyId", "type", "aggregateType", "aggregateId", "sourceKey", "payload", "occurredAt")
  VALUES (property_id, event_type, 'order', NEW."orderId", 'order-event:' || NEW."id"::text, event_payload, NEW."createdAt")
  ON CONFLICT ("sourceKey") DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER order_webhook_outbox AFTER INSERT ON "order_events" FOR EACH ROW EXECUTE FUNCTION hotelqr_order_webhook_outbox();

CREATE OR REPLACE FUNCTION hotelqr_payment_webhook_outbox() RETURNS trigger AS $$
DECLARE property_id TEXT;
BEGIN
  IF NEW."status" NOT IN ('captured', 'refunded') OR (TG_OP = 'UPDATE' AND NEW."status" IS NOT DISTINCT FROM OLD."status") THEN RETURN NEW; END IF;
  SELECT "propertyId" INTO property_id FROM "orders" WHERE "id" = NEW."orderId";
  INSERT INTO "webhook_events" ("propertyId", "type", "aggregateType", "aggregateId", "sourceKey", "payload", "occurredAt")
  VALUES (property_id, 'payment.' || NEW."status", 'payment', NEW."id", 'payment:' || NEW."id"::text || ':' || NEW."status",
    jsonb_build_object('paymentId', NEW."id", 'orderId', NEW."orderId", 'provider', NEW."provider", 'amountMinor', NEW."amountMinor", 'refundedAmountMinor', NEW."refundedAmountMinor", 'currency', NEW."currency", 'status', NEW."status"), CURRENT_TIMESTAMP)
  ON CONFLICT ("sourceKey") DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER payment_webhook_outbox AFTER INSERT OR UPDATE OF "status" ON "payments" FOR EACH ROW EXECUTE FUNCTION hotelqr_payment_webhook_outbox();

CREATE OR REPLACE FUNCTION hotelqr_pms_webhook_outbox() RETURNS trigger AS $$
DECLARE property_id TEXT;
BEGIN
  IF NEW."status" NOT IN ('posted', 'failed') OR (TG_OP = 'UPDATE' AND NEW."status" IS NOT DISTINCT FROM OLD."status") THEN RETURN NEW; END IF;
  SELECT "propertyId" INTO property_id FROM "orders" WHERE "id" = NEW."orderId";
  INSERT INTO "webhook_events" ("propertyId", "type", "aggregateType", "aggregateId", "sourceKey", "payload", "occurredAt")
  VALUES (property_id, 'pms.' || NEW."status", 'pms_posting', NEW."id", 'pms:' || NEW."id"::text || ':' || NEW."status" || ':' || NEW."attempts"::text,
    jsonb_build_object('postingId', NEW."id", 'orderId', NEW."orderId", 'vendor', NEW."pmsVendor", 'folioRef', NEW."pmsFolioRef", 'amountMinor', NEW."amountMinor", 'status', NEW."status", 'attempts', NEW."attempts", 'error', NEW."lastError"), CURRENT_TIMESTAMP)
  ON CONFLICT ("sourceKey") DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER pms_webhook_outbox AFTER INSERT OR UPDATE OF "status" ON "pms_postings" FOR EACH ROW EXECUTE FUNCTION hotelqr_pms_webhook_outbox();
