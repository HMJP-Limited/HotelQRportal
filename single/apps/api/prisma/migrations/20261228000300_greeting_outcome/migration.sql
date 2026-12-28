-- Keep minimal greeting outcomes after the shared 90-day delivery log expires.
ALTER TABLE greeting_dispatches ADD COLUMN outcome TEXT NOT NULL DEFAULT 'sending',
 ADD COLUMN detail TEXT;
CREATE INDEX "greeting_dispatches_propertyId_outcome_idx" ON greeting_dispatches ("propertyId", outcome);
CREATE FUNCTION greeting_outcome_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE greeting_dispatches SET outcome=NEW.status,detail=NEW."lastError"
 WHERE id=NEW.id AND "propertyId"=NEW."propertyId";
 RETURN NEW;
END;
$$;
CREATE TRIGGER greeting_outcome AFTER UPDATE OF status, "lastError" ON notification_deliveries
 FOR EACH ROW WHEN (NEW.event IN ('staff.greeting','system.greeting_test'))
 EXECUTE FUNCTION greeting_outcome_update();
