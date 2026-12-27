BEGIN;
CREATE TABLE store_periods22(
  property_id text NOT NULL REFERENCES properties(id), through_day date NOT NULL,
  document text NOT NULL REFERENCES store_documents(id), totals jsonb NOT NULL,
  opened_by text REFERENCES store_documents(id), created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(property_id,document)
);
CREATE UNIQUE INDEX store_period_current ON store_periods22(property_id,through_day) WHERE opened_by IS NULL;
CREATE TABLE store_accounts22(
  property_id text NOT NULL REFERENCES properties(id), account text NOT NULL,
  category text NOT NULL, document text NOT NULL REFERENCES store_documents(id),
  PRIMARY KEY(property_id,account)
);
CREATE INDEX store_docs_kind_history ON store_documents(property_id,kind,updated);
CREATE INDEX store_journal_reconcile ON store_journal(property_id,created,item,location);
CREATE FUNCTION store_lock_period22() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM store_periods22 s JOIN properties p ON p.id=s.property_id
 WHERE s.property_id=NEW.property_id AND s.opened_by IS NULL
 AND (NEW.created AT TIME ZONE p."timeZone")::date<=s.through_day) THEN
  RAISE EXCEPTION 'Inventory accounting period is closed';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_closed_period BEFORE INSERT ON store_postings FOR EACH ROW EXECUTE FUNCTION store_lock_period22();
COMMIT;
