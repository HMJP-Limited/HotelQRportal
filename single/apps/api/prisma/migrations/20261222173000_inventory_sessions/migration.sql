BEGIN;
CREATE TABLE store_sessions (
 document text PRIMARY KEY REFERENCES store_documents(id) DEFERRABLE INITIALLY DEFERRED, property_id text NOT NULL REFERENCES properties(id),
 location text NOT NULL, frozen_until timestamptz, closed_at timestamptz, business_day date NOT NULL,
 snapshot jsonb NOT NULL, counts jsonb NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX store_session_active ON store_sessions(property_id,location) WHERE closed_at IS NULL;
CREATE TABLE store_delegations (
 property_id text NOT NULL REFERENCES properties(id), staff text NOT NULL REFERENCES users(id),
 location text NOT NULL, duty text NOT NULL, ceiling integer NOT NULL DEFAULT 0,
 PRIMARY KEY(property_id,staff,location)
);
CREATE TABLE store_finance (
 document text NOT NULL REFERENCES store_documents(id), property_id text NOT NULL REFERENCES properties(id),
 supplier text NOT NULL REFERENCES suppliers(id), invoice text NOT NULL, due date NOT NULL,
 amount int NOT NULL CHECK(amount>0), expense text REFERENCES expenses(id),
 paid int NOT NULL DEFAULT 0 CHECK(paid>=0 AND paid<=amount), rows jsonb NOT NULL,
 PRIMARY KEY(property_id,supplier,invoice)
);
CREATE UNIQUE INDEX inventory_invoice ON store_finance(property_id,supplier,upper(invoice));
CREATE TABLE store_journal(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, movement text UNIQUE NOT NULL REFERENCES stock_movements(id) ON DELETE CASCADE,
 property_id text NOT NULL, location text NOT NULL, item text NOT NULL, qty int NOT NULL, closing int NOT NULL,
 unit numeric, average numeric, value numeric, debit text NOT NULL, credit text NOT NULL,
 created timestamptz NOT NULL DEFAULT now());
CREATE INDEX store_journal_item ON store_journal(property_id,location,item,seq DESC);
CREATE INDEX store_journal_time ON store_journal(property_id,created);
CREATE TABLE store_subscriptions(property_id text NOT NULL, staff text NOT NULL REFERENCES users(id),
 frequency text NOT NULL, next_run timestamptz NOT NULL, last_report jsonb,
 PRIMARY KEY(property_id,staff));
CREATE TABLE store_evidence(document text NOT NULL REFERENCES store_documents(id), request text PRIMARY KEY,
 staff text NOT NULL REFERENCES users(id), image text NOT NULL);
CREATE OR REPLACE FUNCTION store_post_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b record; price numeric; prev numeric; avg_price numeric; account text; old_qty int;
BEGIN
 IF NEW.quantity=0 THEN RETURN NEW; END IF;
 SELECT s."locationKey" loc,s."menuItemId" item,s."onHand" closing,i."costPriceMinor" cost
 INTO b FROM stock_balances s JOIN menu_items i ON i.id=s."menuItemId" WHERE s.id=NEW."balanceId";
 IF EXISTS(SELECT FROM store_sessions WHERE property_id=NEW."propertyId" AND location=b.loc AND closed_at IS NULL AND frozen_until>now())
 THEN RAISE EXCEPTION 'Stocktake in progress, finish or release the count before moving stock'; END IF;
 SELECT average INTO prev FROM store_journal WHERE property_id=NEW."propertyId" AND location=b.loc AND item=b.item ORDER BY seq DESC LIMIT 1;
 prev:=coalesce(prev,b.cost);
 old_qty:=b.closing-NEW.quantity;
 IF NEW.kind='transfer_in' THEN
   SELECT j.unit INTO price FROM store_journal j JOIN stock_movements m ON m.id=j.movement WHERE m."eventKey"=left(NEW."eventKey",-3) AND j.property_id=NEW."propertyId";
 ELSIF NEW.quantity>0 THEN
   price:=nullif(current_setting('hotelqr.unit_price',true),'')::numeric;
 END IF;
 price:=coalesce(price,prev,b.cost);
 avg_price:=CASE WHEN NEW.quantity<0 THEN prev WHEN old_qty=0 THEN price
 ELSE round((prev*old_qty+price*NEW.quantity)/nullif(b.closing,0),6) END;
 account:=CASE WHEN NEW.kind='fulfill' THEN 'Cost of sales' WHEN NEW.kind IN ('transfer','transfer_in') THEN 'Transfers'
 WHEN NEW.kind='opening' THEN 'Opening balances' WHEN NEW.kind IN ('receive','receipt','return') THEN 'Goods received'
 WHEN NEW.kind IN ('production','production_use') THEN 'Work in progress' WHEN NEW.kind='waste' THEN 'Stock loss'
 WHEN NEW.kind='department_issue' THEN 'Internal consumption' ELSE 'Adjustments' END;
 INSERT INTO store_journal(movement,property_id,location,item,qty,closing,unit,average,value,debit,credit)
 VALUES(NEW.id,NEW."propertyId",b.loc,b.item,NEW.quantity,b.closing,price,avg_price,abs(NEW.quantity)*price,
 CASE WHEN NEW.quantity>0 THEN 'Inventory' ELSE account END,CASE WHEN NEW.quantity<0 THEN 'Inventory' ELSE account END);
 RETURN NEW;
END $$;
CREATE TRIGGER store_post_after AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION store_post_entry();
CREATE TABLE store_devices(
 token text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
 staff text NOT NULL REFERENCES users(id), family text NOT NULL, checked timestamptz NOT NULL DEFAULT now(),
 UNIQUE(staff,family));
COMMIT;
