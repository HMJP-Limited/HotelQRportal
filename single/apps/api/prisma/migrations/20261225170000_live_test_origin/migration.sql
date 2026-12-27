-- Capture the original operator once. Changing an account or reassigning a bill
-- must never change the classification of a sale that already happened.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE live_test_orders (
  order_id text PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  property_id text NOT NULL,
  operator_id text NOT NULL
);
CREATE INDEX live_test_property_operator ON live_test_orders(property_id,operator_id);

CREATE FUNCTION capture_live_test_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sale text;
  operator text;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    sale := NEW.id;
    operator := NEW."createdByStaff";
  ELSE
    sale := NEW."orderId";
    operator := NEW."actorId";
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE id=operator AND "isTestAccount") THEN
    INSERT INTO live_test_orders (order_id,property_id,operator_id)
    SELECT id,"propertyId",operator FROM orders WHERE id=sale AND NOT "isSynthetic"
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capture_test_creator AFTER INSERT ON orders
FOR EACH ROW WHEN (NEW."createdByStaff" IS NOT NULL) EXECUTE FUNCTION capture_live_test_order();
CREATE TRIGGER capture_test_placement AFTER INSERT ON order_events
FOR EACH ROW WHEN (NEW.revision=1 AND NEW."actorType"='staff') EXECUTE FUNCTION capture_live_test_order();

-- Before conversion existed the test flag was fixed for the life of the account.
INSERT INTO live_test_orders (order_id,property_id,operator_id)
SELECT o.id,o."propertyId",u.id FROM orders o
LEFT JOIN order_events e ON e."orderId"=o.id AND e.revision=1 AND e."actorType"='staff'
JOIN users u ON u.id=coalesce(o."createdByStaff",e."actorId")
WHERE u."isTestAccount" AND NOT o."isSynthetic"
ON CONFLICT DO NOTHING;
COMMIT;
