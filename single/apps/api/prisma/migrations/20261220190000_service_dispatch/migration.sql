BEGIN;
-- The order line is the permanent dispatch key, including during payment retries.
ALTER TABLE service_requests ADD COLUMN "paidItemId" text REFERENCES order_items(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX service_paid_line ON service_requests ("paidItemId");
DROP INDEX service_requests_active_session_type_key;
CREATE UNIQUE INDEX service_requests_active_session_type_key ON service_requests ("guestSessionId",type)
 WHERE status IN ('open','claimed') AND "paidItemId" IS NULL;
ALTER TABLE service_requests DROP CONSTRAINT service_requests_status_check,
 ADD CONSTRAINT service_requests_status_check CHECK (status IN ('open','claimed','completed','cancelled','scheduled'));
CREATE FUNCTION dispatch_hotel_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sale orders%ROWTYPE; kind text; dept text;
BEGIN
 kind:=NEW."menuItemSnapshot"->>'serviceType';
 IF kind IS NULL OR kind NOT IN ('towels','spa','concierge') THEN RETURN NEW; END IF;
 IF NEW.status IN ('cancelled','voided') THEN
   UPDATE service_requests SET status='cancelled',"updatedAt"=now() WHERE "paidItemId"=NEW.id AND status IN ('open','scheduled','claimed');
   RETURN NEW;
 END IF;
 SELECT * INTO sale FROM orders WHERE id=NEW."orderId";
 IF sale."guestSessionId" IS NULL OR sale."isSynthetic" THEN RETURN NEW; END IF;
 dept:=CASE kind WHEN 'towels' THEN 'Housekeeping' WHEN 'spa' THEN 'Spa' ELSE 'Reception' END;
 INSERT INTO service_requests(id,"paidItemId","guestSessionId","propertyId","outletId","roomId","tableId",type,status,"locationLabel","assignedSection",details,quantity,"updatedAt")
 SELECT NEW.id,NEW.id,sale."guestSessionId",sale."propertyId",sale."outletId",sale."roomId",sale."tableId",kind,
 CASE WHEN sale.status='placed' AND (sale."releaseAt" IS NULL OR sale."releaseAt"<=now()) THEN 'open' ELSE 'scheduled' END,
 COALESCE((SELECT 'Room '||number FROM rooms WHERE id=sale."roomId"),(SELECT 'Table '||label FROM tables WHERE id=sale."tableId"),'Outlet pickup'),
 dept,concat_ws(' · ', '#'||sale.number,NEW.quantity||' × '||(NEW."menuItemSnapshot"->>'name'),nullif(NEW."menuItemSnapshot"->>'notes','')),CASE WHEN NEW.quantity<=10 THEN NEW.quantity END,now()
 ON CONFLICT ("paidItemId") DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER hotel_dispatch AFTER INSERT OR UPDATE OF status ON order_items
 FOR EACH ROW WHEN (NEW."menuItemSnapshot"->>'serviceType' IS NOT NULL) EXECUTE FUNCTION dispatch_hotel_line();
CREATE FUNCTION sync_hotel_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE service_requests r SET status=CASE
 WHEN NEW.status IN ('cancelled','expired','voided') THEN 'cancelled'
 WHEN r.status='scheduled' AND NEW.status IN ('placed','accepted','preparing','ready','out_for_delivery','delivered','collected')
 AND (NEW."releaseAt" IS NULL OR NEW."releaseAt"<=now()) THEN 'open' ELSE r.status END,
 "roomId"=NEW."roomId","tableId"=NEW."tableId",
 "locationLabel"=COALESCE((SELECT 'Room '||number FROM rooms WHERE id=NEW."roomId"),(SELECT 'Table '||label FROM tables WHERE id=NEW."tableId"),'Outlet pickup'),
 "updatedAt"=now()
 FROM order_items i WHERE i."orderId"=NEW.id AND r."paidItemId"=i.id AND r.status IN ('scheduled','open','claimed');
 RETURN NEW;
END $$;
CREATE TRIGGER hotel_dispatch_state AFTER UPDATE OF status,"tableId","roomId","releaseAt" ON orders
 FOR EACH ROW EXECUTE FUNCTION sync_hotel_dispatch();
COMMIT;
