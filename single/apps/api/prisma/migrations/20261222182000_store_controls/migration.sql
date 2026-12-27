BEGIN;
CREATE TABLE store_periods (
 property_id text NOT NULL REFERENCES properties(id), location text NOT NULL, day date NOT NULL,
 document text NOT NULL UNIQUE REFERENCES store_documents(id), snapshot jsonb NOT NULL,
 PRIMARY KEY(property_id,location,day)
);
CREATE TABLE store_holds (
 property_id text NOT NULL REFERENCES properties(id), balance text NOT NULL REFERENCES stock_balances(id),
 batch text PRIMARY KEY REFERENCES sku_lots(id), document text NOT NULL REFERENCES store_documents(id)
);
CREATE INDEX store_hold_balance ON store_holds(balance);
ALTER TABLE store_finance ADD COLUMN credited int NOT NULL DEFAULT 0 CHECK(credited>=0 AND paid+credited<=amount);
CREATE UNIQUE INDEX store_return_credit ON store_documents(property_id,(data->>'bill'),upper(data->>'credit'))
 WHERE kind='VendorReturn' AND state='Closed';
CREATE FUNCTION store_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE loc text;
BEGIN
 IF NEW.quantity=0 AND NEW."reservedDelta"<=0 THEN RETURN NEW; END IF;
 SELECT "locationKey" INTO loc FROM stock_balances WHERE id=NEW."balanceId";
 IF EXISTS (SELECT 1 FROM store_periods c JOIN properties p ON c.property_id=p.id
  WHERE p.id=NEW."propertyId" AND c.location=loc AND c.day=(clock_timestamp() AT TIME ZONE p."timeZone")::date)
 THEN RAISE EXCEPTION 'Inventory period closed'; END IF;
 IF EXISTS (SELECT 1 FROM store_holds WHERE balance=NEW."balanceId") THEN RAISE EXCEPTION 'Stock under quarantine'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER store_guard BEFORE INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION store_guard();
-- Cost is captured from the original fulfilment movements, including ingredient reservations.
CREATE VIEW store_fulfilled_cost AS
 SELECT j.property_id,split_part(split_part(m."eventKey",':',2),'#',1) line_id,
 CASE WHEN count(*)=count(j.value) THEN sum(j.value) END AS cost
 FROM store_journal j JOIN stock_movements m ON m.id=j.movement
 WHERE m.kind='fulfill' AND m."eventKey" LIKE 'fulfill:%'
 GROUP BY 1,2;
COMMIT;
