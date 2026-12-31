BEGIN;
CREATE TABLE checkout_events (
 property_id text NOT NULL, booking text NOT NULL, room text NOT NULL, segment text NOT NULL,
 actor text NOT NULL, departed timestamptz NOT NULL, snapshot jsonb NOT NULL,
 PRIMARY KEY(property_id,booking), UNIQUE(segment)
);
CREATE TRIGGER protect_departure BEFORE UPDATE OR DELETE ON checkout_events FOR EACH ROW EXECUTE FUNCTION immutable_folio();
CREATE TABLE checkout_documents (
 property_id text NOT NULL, booking text NOT NULL, kind text NOT NULL, serial int NOT NULL CHECK(serial>0),
 actor text NOT NULL, paper text NOT NULL, issued timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(property_id,booking,kind,serial), FOREIGN KEY(property_id,booking) REFERENCES checkout_events
);
CREATE TRIGGER protect_checkout_documents BEFORE UPDATE OR DELETE ON checkout_documents FOR EACH ROW EXECUTE FUNCTION immutable_folio();
CREATE INDEX checkout_pending ON hotel_requests(property_id,(data->>'booking')) WHERE kind='Departure' AND state IN ('Pending','Endorsed');
-- Serialize late outlet writes against the same stay locks taken by review and departure.
CREATE FUNCTION checkout_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE link text; target text; stamp timestamp; root text;
BEGIN
 IF TG_TABLE_NAME='orders' THEN
   IF NEW."isSynthetic" THEN RETURN NEW; END IF;
   link:=NEW."roomStayId"; target:=NEW."roomId"; stamp:=NEW."placedAt";
 ELSE
   SELECT "roomStayId","roomId","placedAt" INTO link,target,stamp FROM orders WHERE id=NEW."orderId";
 END IF;
 IF link IS NULL AND target IS NULL THEN RETURN NEW; END IF;
 FOR root IN SELECT coalesce("folioGroupId",id) FROM room_stays WHERE id=link OR
   (link IS NULL AND "roomId"=target AND "checkedInAt"<=stamp AND ("checkedOutAt" IS NULL OR stamp<"checkedOutAt"))
   ORDER BY id FOR UPDATE LOOP
   IF EXISTS(SELECT FROM hotel_requests WHERE kind='Departure' AND state IN ('Pending','Endorsed') AND data->>'booking'=root)
     OR ((TG_OP='INSERT' OR TG_TABLE_NAME='pms_postings' OR (to_jsonb(OLD)->>'roomStayId') IS DISTINCT FROM link) AND EXISTS(SELECT FROM checkout_events WHERE booking=root)) THEN
     RAISE EXCEPTION 'Folio in final review or checked out';
   END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER checkout_orders BEFORE INSERT OR UPDATE OF "roomStayId","roomId","totalMinor","paymentMethod",status ON orders FOR EACH ROW EXECUTE FUNCTION checkout_guard();
CREATE TRIGGER checkout_posts BEFORE INSERT OR UPDATE OF "orderId","amountMinor",status,"pmsFolioRef" ON pms_postings FOR EACH ROW EXECUTE FUNCTION checkout_guard();
COMMIT;
