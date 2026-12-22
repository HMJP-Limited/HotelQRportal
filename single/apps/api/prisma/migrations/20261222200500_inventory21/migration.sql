BEGIN;
CREATE TABLE store_settings21 (
 property_id text NOT NULL REFERENCES properties(id),
 location text NOT NULL, kind text NOT NULL, data jsonb NOT NULL,
 document text NOT NULL REFERENCES store_documents(id), next_run date,
 result text, PRIMARY KEY(property_id,location,kind)
);
CREATE INDEX store21_due ON store_settings21(next_run) WHERE next_run IS NOT NULL;
CREATE TABLE store_isolated (
 document text PRIMARY KEY REFERENCES store_documents(id),
 property_id text NOT NULL REFERENCES properties(id),
 batch text UNIQUE NOT NULL REFERENCES sku_lots(id), balance text NOT NULL REFERENCES stock_balances(id)
);
CREATE INDEX isolated_balance ON store_isolated(balance);
CREATE TABLE store_postings (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 property_id text NOT NULL REFERENCES properties(id),
 location text NOT NULL, event text NOT NULL, reference text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 debit text NOT NULL, credit text NOT NULL, amount numeric(30,6) CHECK(amount >= 0),
 UNIQUE(property_id,event), CHECK(debit<>credit)
);
CREATE INDEX store_postings_date ON store_postings(property_id,created);
-- Use one immutable debit/credit pair per inventory event. Unknown costs remain explicit.
CREATE FUNCTION store21_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE loc text; ref text; diff int;
BEGIN
 IF TG_TABLE_NAME='store_journal' THEN
   INSERT INTO store_postings(property_id,location,event,reference,debit,credit,amount)
   VALUES(NEW.property_id,NEW.location,'movement/'||NEW.movement,NEW.movement,NEW.debit,NEW.credit,NEW.value);
 ELSIF TG_TABLE_NAME='store_finance' THEN
   SELECT source INTO STRICT loc FROM store_documents WHERE id=NEW.document;
   ref:=NEW.document||'/'||NEW.invoice;
   IF OLD.expense IS NULL AND NEW.expense IS NOT NULL THEN
     SELECT coalesce((data->>'invoiceVariance')::int,0) INTO diff FROM store_documents WHERE id=NEW.document;
     INSERT INTO store_postings(property_id,location,event,reference,debit,credit,amount)
     VALUES(NEW.property_id,loc,'invoice/'||NEW.expense,ref,'Goods received','Trade payables',NEW.amount-diff);
     IF diff<>0 THEN
       INSERT INTO store_postings(property_id,location,event,reference,debit,credit,amount)
       VALUES(NEW.property_id,loc,'variance/'||NEW.expense,ref,
        CASE WHEN diff>0 THEN 'Purchase variance' ELSE 'Trade payables' END,
        CASE WHEN diff>0 THEN 'Trade payables' ELSE 'Purchase variance' END,abs(diff));
     END IF;
   END IF;
   IF NEW.paid>OLD.paid THEN
     INSERT INTO store_postings(property_id,location,event,reference,debit,credit,amount)
     VALUES(NEW.property_id,loc,'paid/'||NEW.expense||'/'||NEW.paid,ref,'Trade payables','Settlement clearing',NEW.paid-OLD.paid);
   END IF;
   IF NEW.credited>OLD.credited THEN
     INSERT INTO store_postings(property_id,location,event,reference,debit,credit,amount)
     VALUES(NEW.property_id,loc,'credit/'||NEW.expense||'/'||NEW.credited,ref,'Trade payables','Goods received',NEW.credited-OLD.credited);
   END IF;
 ELSIF NEW.kind='Petty' AND NEW.state='Closed' AND OLD.state='Requested' THEN
   INSERT INTO store_postings(property_id,location,event,reference,debit,credit,amount)
   VALUES(NEW.property_id,NEW.source,'cash/'||NEW.id,'ST-'||NEW.number,
     CASE WHEN NEW.data->>'flow'='Fund' THEN 'Petty cash' ELSE 'Petty expenses' END,
     CASE WHEN NEW.data->>'flow'='Fund' THEN 'Settlement clearing' ELSE 'Petty cash' END,
     (NEW.data->>'total')::numeric*100);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER store21_inventory AFTER INSERT ON store_journal FOR EACH ROW EXECUTE FUNCTION store21_entry();
CREATE TRIGGER store21_payables AFTER UPDATE ON store_finance FOR EACH ROW EXECUTE FUNCTION store21_entry();
CREATE TRIGGER store21_petty AFTER UPDATE ON store_documents FOR EACH ROW WHEN(NEW.kind='Petty') EXECUTE FUNCTION store21_entry();

CREATE OR REPLACE FUNCTION sku_move_lots() RETURNS trigger LANGUAGE plpgsql AS $$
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
   AND NOT EXISTS(SELECT 1 FROM store_isolated x WHERE x.batch=sku_lots.id)
   AND (nullif(current_setting('hotelqr.dispose_lot',true),'') IS NULL OR id=current_setting('hotelqr.dispose_lot',true))
   AND (NEW.kind<>'fulfill' OR expires IS NULL OR expires>=today)
   ORDER BY expires NULLS LAST,created,id FOR UPDATE LOOP
   taken:=least(units,rec.remaining);
   UPDATE sku_lots SET remaining=remaining-taken WHERE id=rec.id;
   INSERT INTO sku_lot_moves VALUES(NEW.id,rec.id,taken);
   units:=units-taken;
   EXIT WHEN units=0;
 END LOOP;
 IF nullif(current_setting('hotelqr.dispose_lot',true),'') IS NOT NULL AND units<>0 THEN
   RAISE EXCEPTION 'Isolated quantity changed';
 END IF;
 IF EXISTS(SELECT FROM store_isolated WHERE balance=NEW."balanceId") AND
   (SELECT "onHand"-reserved FROM stock_balances WHERE id=NEW."balanceId") <
   (SELECT coalesce(sum(remaining),0) FROM sku_lots WHERE balance_id=NEW."balanceId" AND EXISTS(SELECT FROM store_isolated WHERE batch=sku_lots.id)) THEN
   RAISE EXCEPTION 'Insufficient released stock';
 END IF;
 IF NEW.kind='fulfill' AND (SELECT "onHand" FROM stock_balances WHERE id=NEW."balanceId") <
   (SELECT coalesce(sum(remaining),0) FROM sku_lots WHERE balance_id=NEW."balanceId") THEN
   RAISE EXCEPTION 'Insufficient unexpired stock';
 END IF;
 RETURN NEW;
END $$;
COMMIT;
