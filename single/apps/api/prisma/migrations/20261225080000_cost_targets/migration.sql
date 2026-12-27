BEGIN;
SET LOCAL lock_timeout = '5s';
-- Preserve the cost captured by normal order pricing. Other writers, e.g.
-- breakfast delivery, also capture a cost when their order line is created.
-- Never derive a price for an existing line from a later catalogue revision.
CREATE FUNCTION capture_order_cost() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price integer; code text; snapshot jsonb;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW."menuItemSnapshot"->'costPriceMinor' IS DISTINCT FROM OLD."menuItemSnapshot"->'costPriceMinor'
      OR NEW."menuItemSnapshot"->'costCurrency' IS DISTINCT FROM OLD."menuItemSnapshot"->'costCurrency'
      OR NEW."menuItemSnapshot"->'costCapturedAt' IS DISTINCT FROM OLD."menuItemSnapshot"->'costCapturedAt'
    THEN RAISE EXCEPTION 'Order-line cost is frozen'; END IF;
    RETURN NEW;
  END IF;
  snapshot := NEW."menuItemSnapshot";
  IF jsonb_typeof(snapshot) <> 'object' THEN RETURN NEW; END IF;
  IF NOT (snapshot ? 'costPriceMinor') THEN
    SELECT m."costPriceMinor", p."baseCurrency" INTO price,code
    FROM orders o JOIN properties p ON p.id=o."propertyId"
    JOIN outlet_menu_items x ON x.id=NEW."outletMenuItemId"
    JOIN menu_items m ON m.id=x."menuItemId" AND m."propertyId"=p.id
    WHERE o.id=NEW."orderId" AND o.currency=p."baseCurrency";
    snapshot := snapshot || jsonb_build_object('costPriceMinor',price,'costCurrency',code);
  END IF;
  NEW."menuItemSnapshot" := snapshot || jsonb_build_object('costCapturedAt',statement_timestamp());
  RETURN NEW;
END $$;
CREATE TRIGGER freeze_order_cost BEFORE INSERT OR UPDATE OF "menuItemSnapshot" ON order_items
FOR EACH ROW EXECUTE FUNCTION capture_order_cost();

CREATE TABLE outlet_targets (
  id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
  outlet_id text NOT NULL REFERENCES outlets(id),
  cadence text NOT NULL CHECK (cadence IN ('day','week','month')),
  metric text NOT NULL CHECK (metric IN ('sales','net','orders','units','due','executive')),
  currency text NOT NULL, goal bigint NOT NULL CHECK (goal>0),
  tolerance integer NOT NULL CHECK (tolerance BETWEEN 0 AND 100),
  grace integer NOT NULL CHECK (grace BETWEEN 0 AND 95),
  enabled boolean NOT NULL, revision integer NOT NULL DEFAULT 1,
  changed_by text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now(),
  next_check timestamptz NOT NULL DEFAULT now(), last_check timestamptz,
  result jsonb,
  UNIQUE(property_id,outlet_id,cadence,metric)
);
CREATE INDEX outlet_target_due ON outlet_targets(next_check) WHERE enabled;
CREATE TABLE outlet_variances (
  id text PRIMARY KEY, target_id text NOT NULL REFERENCES outlet_targets(id),
  revision integer NOT NULL, cycle date NOT NULL, status text NOT NULL,
  opened timestamptz NOT NULL, cleared timestamptz, resolution text,
  acknowledged timestamptz, reviewer text, note text, details jsonb NOT NULL
);
CREATE UNIQUE INDEX outlet_variance_open ON outlet_variances(target_id) WHERE cleared IS NULL;
CREATE INDEX outlet_variance_history ON outlet_variances(target_id,opened DESC);
CREATE TABLE outlet_target_periods (
  target_id text NOT NULL REFERENCES outlet_targets(id),revision integer NOT NULL,
  cycle date NOT NULL,details jsonb NOT NULL,recorded timestamptz NOT NULL,
  PRIMARY KEY (target_id,revision,cycle)
);
COMMIT;
