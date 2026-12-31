CREATE TABLE payroll_dispatch (
 property_id text NOT NULL REFERENCES properties(id), run text NOT NULL, employee text NOT NULL,
 reference text PRIMARY KEY, batch text NOT NULL, gateway text NOT NULL, sealed text NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','checking','attention','cleared','rejected')),
 checks integer NOT NULL DEFAULT 0, due timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
 UNIQUE(property_id, run, employee), FOREIGN KEY(property_id,batch) REFERENCES workforce_records(property_id,id)
);
CREATE INDEX payroll_dispatch_due ON payroll_dispatch(due) WHERE status IN ('queued','checking','attention');

-- Deliver only explicitly selected metadata. No record snapshots, bank details or staff names.
CREATE FUNCTION hotelqr_activity_webhook() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 event_name text := TG_ARGV[0];
 hotel text;
 item text;
 operation text := lower(TG_OP);
 action_name text;
BEGIN
 IF TG_ARGV[1]='property_id' THEN hotel:=NEW.property_id;
 ELSIF TG_ARGV[1]='order_id' THEN SELECT "propertyId" INTO hotel FROM orders WHERE id=NEW.order_id;
 ELSIF TG_ARGV[1]='orderId' THEN SELECT "propertyId" INTO hotel FROM orders WHERE id=NEW."orderId";
 ELSE hotel:=NEW."propertyId"; END IF;
 IF hotel IS NULL OR NOT EXISTS(SELECT FROM webhook_subscriptions WHERE "propertyId"=hotel AND status='active') THEN RETURN NEW; END IF;
 IF event_name='workforce' THEN
  action_name:=NEW.kind;
  IF NEW.kind IN ('Payment','Run','Reconcile','PayrollClose','Exchange','Receipt','Disburse','Destination','PostPayroll','Remittance','Resolution','Statement','Supplement','NativeCheck') THEN event_name:='payroll'; END IF;
  event_name:=event_name||'.'||lower(coalesce(NEW.decision,'submitted'));
 ELSIF event_name='transfer' THEN
  IF TG_OP='UPDATE' AND NEW.status=OLD.status THEN RETURN NEW; END IF;
  event_name:='transfer.'||NEW.status;
 ELSIF event_name='audit.recorded' THEN
  action_name:=NEW.action;
 ELSIF event_name='hotel.control' OR event_name='inventory.document' THEN
  action_name:=NEW.kind;
 END IF;
 IF NOT EXISTS(SELECT FROM webhook_subscriptions WHERE "propertyId"=hotel AND status='active' AND event_name=ANY(events)) THEN RETURN NEW; END IF;
 item:=to_jsonb(NEW)->>TG_ARGV[2];
 IF item IS NULL THEN RETURN NEW; END IF;
 INSERT INTO webhook_events("propertyId",type,"aggregateType","aggregateId","sourceKey",payload,"occurredAt")
 VALUES(hotel,event_name,TG_TABLE_NAME,item,'activity:'||gen_random_uuid()::text,jsonb_strip_nulls(jsonb_build_object('recordId',item,'operation',operation,'action',action_name)),clock_timestamp());
 RETURN NEW;
END $$;
CREATE TRIGGER activity_payroll_dispatch AFTER INSERT OR UPDATE OF status ON payroll_dispatch FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('transfer','property_id','reference');
CREATE TRIGGER activity_workforce_records AFTER INSERT OR UPDATE OF decision ON workforce_records FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('workforce','property_id','id');
CREATE TRIGGER activity_store_postings AFTER INSERT ON store_postings FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('ledger.posted','property_id','seq');
CREATE TRIGGER activity_store_documents AFTER INSERT OR UPDATE ON store_documents FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('inventory.document','property_id','id');
CREATE TRIGGER activity_hotel_controls AFTER INSERT OR UPDATE ON hotel_controls FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('hotel.control','property_id','id');
CREATE TRIGGER activity_staff_support_requests AFTER INSERT OR UPDATE ON staff_support_requests FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('support.changed','property_id','id');
CREATE TRIGGER activity_staff_shifts AFTER INSERT OR UPDATE ON staff_shifts FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('shift.changed','propertyId','id');
CREATE TRIGGER activity_stock_movements AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('stock.moved','propertyId','id');
CREATE TRIGGER activity_report_runs AFTER INSERT OR UPDATE OF status ON report_runs FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('report.changed','propertyId','id');
CREATE TRIGGER activity_expenses AFTER INSERT OR UPDATE OF status ON expenses FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('expense.changed','propertyId','id');
CREATE TRIGGER activity_role_assignments AFTER INSERT OR UPDATE ON role_assignments FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('access.changed','propertyId','id');
CREATE TRIGGER activity_audit_logs AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('audit.recorded','propertyId','id');
CREATE TRIGGER activity_breakfast_actions AFTER INSERT ON breakfast_actions FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('breakfast.recorded','propertyId','requestId');
CREATE TRIGGER activity_notification_events AFTER INSERT ON notification_events FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('notification.created','propertyId','id');
CREATE TRIGGER activity_split_sales AFTER INSERT OR UPDATE ON split_sales FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('split.changed','order_id','id');
CREATE TRIGGER activity_delivery_exceptions AFTER INSERT OR UPDATE OF status ON delivery_exceptions FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('delivery.exception','orderId','id');
CREATE TRIGGER activity_delivery_proofs AFTER INSERT OR UPDATE OF status ON delivery_proofs FOR EACH ROW EXECUTE FUNCTION hotelqr_activity_webhook('delivery.proof','orderId','id');
