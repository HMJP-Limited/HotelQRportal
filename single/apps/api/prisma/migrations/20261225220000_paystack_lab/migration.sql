BEGIN;
CREATE TABLE ps_compliance (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 released boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 0,
 checks jsonb NOT NULL DEFAULT '{}',
 evidence text NOT NULL DEFAULT '',
 actor text, updated timestamptz NOT NULL DEFAULT now(),
 test_secret text, test_revision integer NOT NULL DEFAULT 0, last_callback timestamptz,
 synced timestamptz
);
-- Enrol the existing DVA pilot without changing other hotels' hosted checkout.
INSERT INTO ps_compliance(property_id) SELECT property_id FROM ps_pool_profiles;
CREATE TABLE ps_lab_accounts (
 property_id text NOT NULL REFERENCES ps_compliance ON DELETE CASCADE,
 id text NOT NULL, generation integer NOT NULL,
 number text, customer text, name text, bank text,
 state text NOT NULL CHECK(state IN ('pending','ready','review')),
 expected integer NOT NULL CHECK(expected>0), created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,id), UNIQUE(property_id,generation,number)
);
CREATE TABLE ps_lab_events (
 property_id text NOT NULL REFERENCES ps_compliance ON DELETE CASCADE,
 ref text NOT NULL, source text NOT NULL, scenario text NOT NULL,
 expected integer NOT NULL, amount integer NOT NULL, result text NOT NULL,
 generation integer NOT NULL, deliveries integer NOT NULL DEFAULT 1,
 created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,source,ref)
);
CREATE INDEX ps_lab_recent ON ps_lab_events(property_id,updated DESC);
CREATE TABLE ps_inventory (
 property_id text NOT NULL REFERENCES ps_compliance ON DELETE CASCADE, provider_id text NOT NULL,
 beneficiary text NOT NULL, bank text NOT NULL, last_four text NOT NULL,
 customer text, eligible boolean NOT NULL, seen timestamptz NOT NULL DEFAULT now(),
 confirmed_by text, confirmed_at timestamptz, evidence text,
 retirement text CHECK(retirement IN ('pending','uncertain','retired')),
 retired_at timestamptz, reason text, replacement text,
 PRIMARY KEY(property_id,provider_id), UNIQUE(property_id,replacement),
 FOREIGN KEY(property_id,replacement) REFERENCES ps_inventory(property_id,provider_id)
);
CREATE TABLE ps_reserved_refs (
 reference text PRIMARY KEY, property_id text NOT NULL REFERENCES ps_compliance ON DELETE CASCADE
);
CREATE FUNCTION ps_keep_retired() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status IN ('active','reserve') AND EXISTS(
   SELECT FROM ps_inventory WHERE property_id=NEW."propertyId" AND provider_id=NEW."providerId" AND retirement IS NOT NULL
 ) THEN RAISE EXCEPTION 'Retired or pending Paystack account'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ps_keep_retired BEFORE INSERT OR UPDATE OF status ON collection_accounts
FOR EACH ROW EXECUTE FUNCTION ps_keep_retired();
COMMIT;
