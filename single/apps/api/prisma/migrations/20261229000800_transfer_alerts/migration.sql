CREATE TRIGGER activity_payroll_monitor AFTER UPDATE OF monitor ON payroll_dispatch
FOR EACH ROW WHEN (OLD.monitor IS DISTINCT FROM NEW.monitor AND NEW.monitor='disputed')
EXECUTE FUNCTION hotelqr_activity_webhook('transfer.disputed','property_id','reference');
