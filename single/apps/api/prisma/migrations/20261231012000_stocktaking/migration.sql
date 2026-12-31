BEGIN;
CREATE TABLE hotel_count_history(
 property_id text NOT NULL REFERENCES properties(id), document text NOT NULL, version int NOT NULL CHECK(version>0),
 kind text NOT NULL, action text NOT NULL, actor text NOT NULL REFERENCES users(id),
 actor_name text NOT NULL, recorded timestamptz NOT NULL DEFAULT clock_timestamp(), reason text NOT NULL,
 body jsonb NOT NULL, PRIMARY KEY(property_id,document,version));
CREATE INDEX hotel_count_recent ON hotel_count_history(property_id,recorded DESC);
CREATE FUNCTION hotel_count_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Stocktaking revisions are permanent'; END $$;
CREATE TRIGGER hotel_count_immutable BEFORE UPDATE OR DELETE ON hotel_count_history FOR EACH ROW EXECUTE FUNCTION hotel_count_immutable();
CREATE TABLE hotel_count_pause(property_id text NOT NULL REFERENCES properties(id),location text NOT NULL,document text NOT NULL,until_at timestamptz NOT NULL,PRIMARY KEY(property_id,location));
CREATE FUNCTION hotel_count_paused() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.quantity<>0 AND EXISTS(SELECT 1 FROM hotel_count_pause h JOIN stock_balances b ON b.id=NEW."balanceId" AND b."locationKey"=h.location WHERE h.property_id=NEW."propertyId" AND h.until_at>clock_timestamp())
 THEN RAISE EXCEPTION 'Stocktaking pause in effect'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hotel_count_pause_check BEFORE INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION hotel_count_paused();
CREATE TABLE hotel_count_mail(property_id text NOT NULL,document text NOT NULL,version int NOT NULL,recipient text NOT NULL REFERENCES users(id),state text NOT NULL DEFAULT 'Queued',created timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(property_id,document,version,recipient),FOREIGN KEY(property_id,document,version) REFERENCES hotel_count_history(property_id,document,version));
COMMIT;
