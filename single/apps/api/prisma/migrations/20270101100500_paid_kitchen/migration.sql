-- Only new collection events may release work. Never replay historical receipts.
CREATE TABLE kitchen_payment_events (
  order_id text PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION kitchen_payment_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO kitchen_payment_events(order_id) VALUES (NEW."orderId")
    ON CONFLICT (order_id) DO UPDATE SET queued_at=excluded.queued_at;
  RETURN NEW;
END;
$$;
CREATE TRIGGER kitchen_capture AFTER INSERT OR UPDATE OF status ON payments
 FOR EACH ROW WHEN (NEW.status='captured' AND NEW.provider IS DISTINCT FROM 'payroll') EXECUTE FUNCTION kitchen_payment_event();
CREATE TRIGGER kitchen_cash AFTER INSERT ON cash_collections
 FOR EACH ROW EXECUTE FUNCTION kitchen_payment_event();
CREATE TRIGGER kitchen_room AFTER INSERT OR UPDATE OF status ON pms_postings
 FOR EACH ROW WHEN (NEW.status='posted') EXECUTE FUNCTION kitchen_payment_event();
