BEGIN;
-- No assumed batches for stock received before installation.
CREATE TABLE sku_lots (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 balance_id text NOT NULL REFERENCES stock_balances(id) ON DELETE CASCADE,
 receipt text NOT NULL, lot text NOT NULL, expires date,
 remaining integer NOT NULL CHECK (remaining>=0), unit_cost integer NOT NULL CHECK(unit_cost>=0),
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sku_lots_available ON sku_lots(balance_id,expires,created) WHERE remaining>0;
CREATE INDEX sku_lots_property ON sku_lots(property_id) WHERE remaining>0;
CREATE TABLE sku_lot_moves (
 movement text NOT NULL REFERENCES stock_movements(id) ON DELETE CASCADE,
 batch text NOT NULL REFERENCES sku_lots(id) ON DELETE CASCADE,
 quantity integer NOT NULL CHECK(quantity>0), PRIMARY KEY(movement,batch)
);
CREATE INDEX sku_profiles_latest ON sku_operations(property_id,(payload->>'item'),created DESC) WHERE kind='profile';
CREATE TABLE sku_sale_cost (
 line_id text PRIMARY KEY REFERENCES order_items(id) ON DELETE CASCADE,
 unit_cost integer NOT NULL
);
CREATE FUNCTION sku_capture_cost() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO sku_sale_cost(line_id,unit_cost)
 SELECT NEW.id, i."costPriceMinor" FROM outlet_menu_items b JOIN menu_items i ON b."menuItemId"=i.id
 WHERE b.id=NEW."outletMenuItemId" AND i."costPriceMinor" IS NOT NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER sku_line_cost AFTER INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION sku_capture_cost();
-- Only recorded lots participate. Transfers retain the source batch and expiration.
CREATE FUNCTION sku_move_lots() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rec record; units integer := -NEW.quantity; taken integer; today date;
BEGIN
 IF NEW.kind='transfer_in' THEN
   INSERT INTO sku_lots(property_id,balance_id,receipt,lot,expires,remaining,unit_cost)
   SELECT l.property_id,NEW."balanceId",l.receipt,l.lot,l.expires,m.quantity,l.unit_cost
   FROM stock_movements s JOIN sku_lot_moves m ON m.movement=s.id JOIN sku_lots l ON l.id=m.batch
   WHERE s."eventKey"=left(NEW."eventKey",-3) AND s."propertyId"=NEW."propertyId" AND s.kind='transfer';
   RETURN NEW;
 END IF;
 IF units<=0 OR NOT EXISTS(SELECT FROM sku_lots WHERE balance_id=NEW."balanceId" AND remaining>0) THEN RETURN NEW; END IF;
 SELECT (now() AT TIME ZONE "timeZone")::date INTO today FROM properties WHERE id=NEW."propertyId";
 FOR rec IN SELECT * FROM sku_lots WHERE balance_id=NEW."balanceId" AND remaining>0
   AND (NEW.kind<>'fulfill' OR expires IS NULL OR expires>=today)
   ORDER BY expires NULLS LAST,created,id FOR UPDATE LOOP
   taken:=least(units,rec.remaining);
   UPDATE sku_lots SET remaining=remaining-taken WHERE id=rec.id;
   INSERT INTO sku_lot_moves VALUES(NEW.id,rec.id,taken);
   units:=units-taken;
   EXIT WHEN units=0;
 END LOOP;
 IF NEW.kind='fulfill' AND (SELECT "onHand" FROM stock_balances WHERE id=NEW."balanceId") <
   (SELECT coalesce(sum(remaining),0) FROM sku_lots WHERE balance_id=NEW."balanceId") THEN
   RAISE EXCEPTION 'Insufficient unexpired stock';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sku_fefo AFTER INSERT ON stock_movements FOR EACH ROW WHEN (NEW.quantity<0 OR NEW.kind='transfer_in') EXECUTE FUNCTION sku_move_lots();
COMMIT;
