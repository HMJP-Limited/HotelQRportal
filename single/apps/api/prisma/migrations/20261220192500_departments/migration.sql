BEGIN;
CREATE TABLE service_teams (
  "outletId" text NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  team text NOT NULL, minutes integer NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
  members text[] NOT NULL DEFAULT '{}', paper text NOT NULL DEFAULT '80mm',
  copies integer NOT NULL DEFAULT 1 CHECK(copies BETWEEN 1 AND 3),
  automatic boolean NOT NULL DEFAULT false, revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY ("outletId", team)
);
ALTER TABLE service_requests DROP CONSTRAINT service_requests_type_check,
 ADD CONSTRAINT service_requests_type_check CHECK(type IN ('waiter','bill','housekeeping','towels','concierge','spa','maintenance','laundry')),
 ADD COLUMN "escalatedAt" timestamp, ADD COLUMN "completionNote" text,
 ADD COLUMN "serviceTeam" text GENERATED ALWAYS AS (CASE
 WHEN type='housekeeping' AND details LIKE '[Maintenance]%' THEN 'maintenance'
 WHEN type='housekeeping' AND details LIKE '[Laundry]%' THEN 'laundry'
 WHEN type='towels' THEN 'housekeeping' WHEN type='concierge' THEN 'reception'
 WHEN type='bill' THEN 'cashier' WHEN type='waiter' THEN 'service' ELSE type END) STORED;
CREATE INDEX service_team_queue ON service_requests("outletId","serviceTeam",status,"createdAt");
CREATE TABLE service_activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 "outletId" text NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
 "requestId" text REFERENCES service_requests(id) ON DELETE CASCADE,
 team text NOT NULL, actor text, action text NOT NULL, detail text,
 created timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_original ON service_activity("requestId") WHERE action='original';
CREATE INDEX service_activity_outlet ON service_activity("outletId",created);
CREATE TABLE service_alerts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request text NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
 kind text NOT NULL, available timestamp NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
 dispatched timestamp, accepted integer
);
CREATE INDEX service_alert_pending ON service_alerts(available) WHERE dispatched IS NULL;
CREATE FUNCTION queue_service_alert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='open' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
  INSERT INTO service_alerts(request,kind) VALUES(NEW.id,'opened');
 ELSIF NEW.status='claimed' AND NEW."assignedStaffId" IS DISTINCT FROM OLD."assignedStaffId" THEN
  INSERT INTO service_alerts(request,kind) VALUES(NEW.id,'assigned');
 END IF;
 IF NEW."escalatedAt" IS NOT NULL AND OLD."escalatedAt" IS NULL THEN
  INSERT INTO service_alerts(request,kind) VALUES(NEW.id,'overdue');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_alert AFTER INSERT OR UPDATE ON service_requests FOR EACH ROW EXECUTE FUNCTION queue_service_alert();
CREATE OR REPLACE FUNCTION dispatch_hotel_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sale orders%ROWTYPE; kind text; dept text;
BEGIN
 kind:=NEW."menuItemSnapshot"->>'serviceType';
 IF kind IS NULL OR kind NOT IN ('towels','spa','concierge','laundry','maintenance') THEN RETURN NEW; END IF;
 IF NEW.status IN ('cancelled','voided') THEN
   UPDATE service_requests SET status='cancelled',"updatedAt"=now() WHERE "paidItemId"=NEW.id AND status IN ('open','scheduled','claimed');
   RETURN NEW;
 END IF;
 SELECT * INTO sale FROM orders WHERE id=NEW."orderId";
 IF sale."guestSessionId" IS NULL OR sale."isSynthetic" THEN RETURN NEW; END IF;
 dept:=CASE kind WHEN 'towels' THEN 'Housekeeping' WHEN 'spa' THEN 'Spa' WHEN 'laundry' THEN 'Laundry' WHEN 'maintenance' THEN 'Maintenance' ELSE 'Reception' END;
 INSERT INTO service_requests(id,"paidItemId","guestSessionId","propertyId","outletId","roomId","tableId",type,status,"locationLabel","assignedSection",details,quantity,"updatedAt")
 SELECT NEW.id,NEW.id,sale."guestSessionId",sale."propertyId",sale."outletId",sale."roomId",sale."tableId",kind,
 CASE WHEN sale.status='placed' AND (sale."releaseAt" IS NULL OR sale."releaseAt"<=now()) THEN 'open' ELSE 'scheduled' END,
 COALESCE((SELECT 'Room '||number FROM rooms WHERE id=sale."roomId"),(SELECT 'Table '||label FROM tables WHERE id=sale."tableId"),'Outlet pickup'),
 dept,concat_ws(' · ', '#'||sale.number,NEW.quantity||' × '||(NEW."menuItemSnapshot"->>'name'),nullif(NEW."menuItemSnapshot"->>'notes','')),CASE WHEN NEW.quantity<=10 THEN NEW.quantity END,now()
 ON CONFLICT ("paidItemId") DO NOTHING;
 RETURN NEW;
END $$;
COMMIT;
