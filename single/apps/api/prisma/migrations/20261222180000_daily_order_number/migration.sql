BEGIN;
ALTER TABLE properties ADD COLUMN "dailyNumberDigits" INTEGER NOT NULL DEFAULT 4
  CHECK ("dailyNumberDigits" BETWEEN 4 AND 6);
ALTER TABLE orders ADD COLUMN "dailyNumber" VARCHAR(6), ADD COLUMN "dailyNumberDate" DATE;
CREATE TABLE order_daily_counters (
  "propertyId" TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 999999),
  PRIMARY KEY ("propertyId", day)
);

-- Prisma stores placedAt as a UTC timestamp without time zone. Existing receipts
-- also need a stable reference on reprint. Do not consume numbers for samples.
WITH numbered AS (
  SELECT o.id, ("placedAt" AT TIME ZONE 'UTC' AT TIME ZONE p."timeZone")::date AS day,
    row_number() OVER (PARTITION BY o."propertyId",
      ("placedAt" AT TIME ZONE 'UTC' AT TIME ZONE p."timeZone")::date
      ORDER BY o."placedAt", o.id)::text AS n
  FROM orders o JOIN properties p ON p.id = o."propertyId"
  WHERE NOT o."isSynthetic"
)
UPDATE orders o SET "dailyNumberDate" = numbered.day,
  "dailyNumber" = lpad(n, greatest(length(n), 4), '0')
FROM numbered WHERE numbered.id = o.id;
INSERT INTO order_daily_counters ("propertyId", day, value)
  SELECT "propertyId", "dailyNumberDate", max("dailyNumber"::integer)
  FROM orders WHERE NOT "isSynthetic" GROUP BY 1, 2;

ALTER TABLE orders ADD CONSTRAINT order_daily_reference_valid CHECK (
  ("isSynthetic" AND "dailyNumber" IS NULL AND "dailyNumberDate" IS NULL) OR
  (NOT "isSynthetic" AND "dailyNumberDate" IS NOT NULL AND "dailyNumber" IS NOT NULL
    AND "dailyNumber" ~ '^[0-9]{4,6}$' AND "dailyNumber"::integer > 0)
);
-- Numeric uniqueness survives changes to the number of leading zeros.
CREATE UNIQUE INDEX orders_daily_reference ON orders
  ("propertyId", "dailyNumberDate", ("dailyNumber"::integer));

CREATE FUNCTION assign_daily_order_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  digits integer;
  n text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."propertyId", NEW."dailyNumber", NEW."dailyNumberDate") IS DISTINCT FROM
       (OLD."propertyId", OLD."dailyNumber", OLD."dailyNumberDate") THEN
      RAISE EXCEPTION 'Daily order references cannot be reassigned';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."isSynthetic" THEN RETURN NEW; END IF;
  SELECT "dailyNumberDigits", (NEW."placedAt" AT TIME ZONE 'UTC' AT TIME ZONE "timeZone")::date
    INTO STRICT digits, NEW."dailyNumberDate" FROM properties WHERE id = NEW."propertyId";
  INSERT INTO order_daily_counters ("propertyId", day, value)
    VALUES (NEW."propertyId", NEW."dailyNumberDate", 1)
    ON CONFLICT ("propertyId", day) DO UPDATE SET value = order_daily_counters.value + 1
    RETURNING value::text INTO n;
  NEW."dailyNumber" := lpad(n, greatest(digits, length(n)), '0');
  RETURN NEW;
END;
$$;
CREATE TRIGGER daily_order_reference
  BEFORE INSERT OR UPDATE OF "propertyId", "dailyNumber", "dailyNumberDate" ON orders
  FOR EACH ROW EXECUTE FUNCTION assign_daily_order_number();
COMMIT;
