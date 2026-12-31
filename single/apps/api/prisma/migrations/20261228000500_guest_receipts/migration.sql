CREATE TRIGGER guest_greeting_outcome AFTER UPDATE OF status, "lastError" ON notification_deliveries
 FOR EACH ROW WHEN (NEW.event = 'guest.greeting')
 EXECUTE FUNCTION greeting_outcome_update();
