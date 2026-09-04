-- Forward-only correction: orders expose their reference as "number" in storage.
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
    'orderId', o."id", 'orderNumber', o."number", 'revision', NEW."revision",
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
