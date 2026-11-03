-- PostgreSQL delivers NOTIFY after transaction commit, so live access closes only
-- after the corresponding credential/status change has actually succeeded.
CREATE FUNCTION hotelqr_notify_staff_auth_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('hotelqr_staff_auth', json_build_object('userId', OLD.id)::text);
    RETURN OLD;
  END IF;
  IF NEW."authVersion" IS DISTINCT FROM OLD."authVersion" OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM pg_notify('hotelqr_staff_auth', json_build_object('userId', NEW.id)::text);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER hotelqr_staff_auth_changed
AFTER UPDATE OF "authVersion", status OR DELETE ON users
FOR EACH ROW EXECUTE FUNCTION hotelqr_notify_staff_auth_change();
