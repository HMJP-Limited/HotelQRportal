-- Additive. No historical order triggers routing and no provider is connected at migration time.
CREATE TABLE pos_options (
 property_id text NOT NULL REFERENCES properties(id), area text NOT NULL CHECK(area in ('routing','moniepoint')),
 revision integer NOT NULL, settings jsonb NOT NULL, PRIMARY KEY(property_id,area)
);
CREATE TABLE prep_orders (
 order_id text PRIMARY KEY REFERENCES orders(id), source text NOT NULL REFERENCES outlets(id),
 policy_revision integer NOT NULL, rule jsonb NOT NULL
);
CREATE TABLE prep_tickets (
 id text PRIMARY KEY, order_id text NOT NULL REFERENCES prep_orders(order_id), destination text NOT NULL REFERENCES outlets(id),
 section text NOT NULL CHECK(section IN ('food','drinks')), lines jsonb NOT NULL,
 stage text NOT NULL DEFAULT 'waiting' CHECK(stage IN ('waiting','accepted','preparing','ready','issue','cancelled')),
 revision integer NOT NULL DEFAULT 1, issue text, change text NOT NULL DEFAULT 'NEW',
 print_state text NOT NULL DEFAULT 'pending', printed_by text, updated timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id, section)
);
CREATE INDEX prep_queue ON prep_tickets(destination,stage,updated);
CREATE INDEX prep_sources ON prep_orders(source);
CREATE TABLE moniepoint_entries (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id), outlet_id text NOT NULL REFERENCES outlets(id),
 terminal text NOT NULL, channel text NOT NULL CHECK(channel IN ('card','transfer')),
 reference text NOT NULL, amount integer NOT NULL CHECK(amount>0), created timestamptz NOT NULL DEFAULT now(),
 actor text NOT NULL, payment_id text UNIQUE REFERENCES payments(id), simulation boolean NOT NULL,
 state text NOT NULL, order_number text, UNIQUE(property_id,simulation,reference),
 CHECK((simulation AND payment_id IS NULL) OR (NOT simulation AND payment_id IS NOT NULL AND state='manual'))
);
CREATE INDEX moniepoint_recent ON moniepoint_entries(property_id,created DESC);
CREATE FUNCTION pos_cancel_prep() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE prep_tickets SET stage='cancelled', change='CANCEL', revision=revision+1, updated=now(), print_state='pending',printed_by=NULL WHERE order_id=NEW.id AND stage<>'cancelled';
 RETURN NEW;
END $$;
CREATE TRIGGER prep_cancellations AFTER UPDATE OF status ON orders FOR EACH ROW WHEN (NEW.status in ('cancelled','voided','expired') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION pos_cancel_prep();
