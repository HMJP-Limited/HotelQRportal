\set ON_ERROR_STOP on
-- Run on a restored, isolated database after migration. Never switch writers here.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL TIME ZONE 'UTC';
DO $$
DECLARE p text;
BEGIN
 FOR p IN SELECT id FROM properties ORDER BY id LOOP
  PERFORM pilot_backfill(p,-1);
  IF pilot_backfill(p,-1)<>0 THEN RAISE EXCEPTION 'Non-repeatable mapping'; END IF;
 END LOOP;
 IF EXISTS (
  SELECT 1 FROM pilot_opening s FULL JOIN (SELECT * FROM pilot_baseline WHERE revision=-1) b
  USING(property_id,stable_id) WHERE to_jsonb(s) IS DISTINCT FROM b.item
 ) THEN RAISE EXCEPTION 'Mapped ID, link, exception or amount differs'; END IF;
END $$;
-- Include empty properties. Never combine ledger, debtor and deposit amounts.
COPY (
 WITH dims(kind) AS (VALUES ('room'),('booking'),('stay'),('advance'),('debtor'),('posting'),('credit'),('ledger'),('outlet'),('claim'),('legacy folio'),('registration'),('approved form'),('stay document'),('checkout document')),
 mapped AS (SELECT property_id,item->>'kind' kind,count(*) records,sum((item->>'kobo')::numeric) kobo,
 count(*) FILTER(WHERE item->>'exception' IS NOT NULL) exceptions,
 encode(sha256(convert_to(string_agg(item::text,E'\n' ORDER BY stable_id),'UTF8')),'hex') fingerprint
 FROM pilot_baseline WHERE revision=-1 GROUP BY 1,2)
 SELECT p.id AS property_id,p."baseCurrency" AS currency,d.kind,coalesce(m.records,0) records,
 coalesce(m.kobo,0) kobo,coalesce(m.exceptions,0) exceptions,coalesce(m.fingerprint,'') fingerprint
 FROM properties p CROSS JOIN dims d LEFT JOIN mapped m ON m.property_id=p.id AND m.kind=d.kind
 ORDER BY 1,3
) TO STDOUT WITH (FORMAT csv, HEADER true);
ROLLBACK;
