CREATE TABLE direct_web (
 property_id text NOT NULL, booking text NOT NULL, token_hash text NOT NULL,
 request_hash text NOT NULL, contact text NOT NULL, terms jsonb NOT NULL,
 due integer NOT NULL CHECK(due>=0), gateway_ref text UNIQUE NOT NULL,
 checkout_url text, verified_id text UNIQUE, received integer, verified_at timestamptz,
 payment text NOT NULL CHECK(payment IN ('Pending','Paid','Review','At hotel')),
 created timestamptz NOT NULL DEFAULT now(), next_check timestamptz,
 PRIMARY KEY(property_id,booking), UNIQUE(property_id,token_hash),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE INDEX direct_verify ON direct_web(next_check) WHERE payment='Pending';
CREATE TABLE direct_messages (
 property_id text NOT NULL, booking text NOT NULL, revision integer NOT NULL,
 kind text NOT NULL, due timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'Queued', provider_id text, updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,booking,revision,kind),
 FOREIGN KEY(property_id,booking) REFERENCES direct_web(property_id,booking)
);
CREATE INDEX direct_delivery ON direct_messages(due) WHERE state='Queued';
CREATE FUNCTION direct_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.revision=OLD.revision OR NOT EXISTS(SELECT FROM direct_web WHERE property_id=NEW.property_id AND booking=NEW.id) THEN RETURN NEW; END IF;
 UPDATE direct_messages SET state='Superseded',updated=now() WHERE property_id=NEW.property_id AND booking=NEW.id AND state='Queued' AND kind='Reminder';
 IF NEW.state IN ('Confirmed','Cancelled') THEN
   INSERT INTO direct_messages(property_id,booking,revision,kind)
   VALUES(NEW.property_id,NEW.id,NEW.revision,CASE WHEN NEW.state='Cancelled' THEN 'Cancellation' WHEN OLD.state='Confirmed' THEN 'Amendment' ELSE 'Confirmation' END) ON CONFLICT DO NOTHING;
   IF NEW.state='Confirmed' AND NEW.arrival> (now() AT TIME ZONE 'Africa/Lagos')::date THEN
    INSERT INTO direct_messages(property_id,booking,revision,kind,due)
    VALUES(NEW.property_id,NEW.id,NEW.revision,'Reminder',((NEW.arrival-1)+time '12:00') AT TIME ZONE 'Africa/Lagos') ON CONFLICT DO NOTHING;
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER direct_changes AFTER UPDATE OF revision ON hotel_bookings FOR EACH ROW WHEN (NEW.source='Website') EXECUTE FUNCTION direct_notify();
