BEGIN;

-- An allocator write serializes references across outlets and local dates, including
-- orders entered concurrently in the same weekly or longer period.
CREATE TABLE order_record_id_allocators (
  "propertyId" TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  "lockVersion" BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE properties DROP CONSTRAINT "properties_dailyNumberDigits_check",
  ADD CONSTRAINT "properties_dailyNumberDigits_check"
    CHECK ("dailyNumberDigits" IN (4, 5, 6, 7, 8, 9, 10, 12));
DROP TRIGGER daily_order_reference ON orders;
DROP INDEX orders_daily_reference;
ALTER TABLE orders ALTER COLUMN "dailyNumber" TYPE VARCHAR(12);
CREATE UNIQUE INDEX orders_daily_reference ON orders
  ("propertyId", "dailyNumberDate", ("dailyNumber"::bigint));
ALTER TABLE orders DROP CONSTRAINT order_daily_reference_valid,
  ADD CONSTRAINT order_daily_reference_valid CHECK (
    ("isSynthetic" AND "dailyNumber" IS NULL AND "dailyNumberDate" IS NULL) OR
    (NOT "isSynthetic" AND "dailyNumberDate" IS NOT NULL AND "dailyNumber" IS NOT NULL
      AND "dailyNumber" ~ '^[0-9]{4,12}$' AND "dailyNumber"::bigint > 0)
  );
ALTER TABLE order_daily_counters DROP CONSTRAINT order_daily_counters_value_check,
  ALTER COLUMN value TYPE BIGINT,
  ADD CONSTRAINT order_daily_counters_value_check CHECK (value BETWEEN 1 AND 999999999999);

CREATE OR REPLACE FUNCTION assign_daily_order_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  digits integer;
  n text;
  ref_day date;
  period_start date;
  period_end date;
  reset_rule text;
  settings jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."propertyId", NEW."dailyNumber", NEW."dailyNumberDate") IS DISTINCT FROM
       (OLD."propertyId", OLD."dailyNumber", OLD."dailyNumberDate") THEN
      RAISE EXCEPTION 'Order references cannot be reassigned';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."isSynthetic" THEN RETURN NEW; END IF;
  INSERT INTO order_record_id_allocators ("propertyId") VALUES (NEW."propertyId")
    ON CONFLICT ("propertyId") DO UPDATE SET "lockVersion" = NOT order_record_id_allocators."lockVersion";
  SELECT "dailyNumberDigits", (NEW."placedAt" AT TIME ZONE 'UTC' AT TIME ZONE "timeZone")::date, branding
    INTO STRICT digits, ref_day, settings FROM properties WHERE id = NEW."propertyId";
  NEW."dailyNumberDate" := ref_day;
  reset_rule := settings->>'recordIdReset';
  CASE reset_rule
    WHEN 'weekly' THEN
      period_start := date_trunc('week', ref_day::timestamp)::date;
      period_end := period_start + 7;
    WHEN 'monthly' THEN
      period_start := date_trunc('month', ref_day::timestamp)::date;
      period_end := (period_start + INTERVAL '1 month')::date;
    WHEN 'quarterly' THEN
      period_start := date_trunc('quarter', ref_day::timestamp)::date;
      period_end := (period_start + INTERVAL '3 months')::date;
    WHEN 'yearly' THEN
      period_start := date_trunc('year', ref_day::timestamp)::date;
      period_end := (period_start + INTERVAL '1 year')::date;
    ELSE
      period_start := ref_day;
      period_end := ref_day + 1;
  END CASE;

  INSERT INTO order_daily_counters ("propertyId", day, value)
    SELECT NEW."propertyId", ref_day, COALESCE(max(value), 0) + 1
    FROM order_daily_counters
    WHERE "propertyId" = NEW."propertyId" AND day >= period_start AND day < period_end
    ON CONFLICT ("propertyId", day) DO UPDATE SET value = excluded.value
    RETURNING value::text INTO n;
  NEW."dailyNumber" := lpad(n, greatest(digits, length(n)), '0');
  RETURN NEW;
END;
$$;
CREATE TRIGGER daily_order_reference
  BEFORE INSERT OR UPDATE OF "propertyId", "dailyNumber", "dailyNumberDate" ON orders
  FOR EACH ROW EXECUTE FUNCTION assign_daily_order_number();
COMMIT;
