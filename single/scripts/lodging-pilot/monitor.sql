-- Supply property_id via psql -v. Fail on missing or unknown property.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL TIME ZONE 'UTC';
SELECT id AS pilot_id FROM properties WHERE id=:'property_id' \gset
WITH
  w AS (SELECT * FROM pilot_writers WHERE property_id=:'pilot_id'),
  openings AS MATERIALIZED (SELECT kind,exception FROM pilot_opening WHERE property_id=:'pilot_id'),
  changes AS (SELECT count(*) n, max(seq) last_seq FROM pilot_changes WHERE property_id=:'pilot_id'),
  signed AS (SELECT DISTINCT day FROM lodging_runs WHERE property_id=:'pilot_id' AND approved IS NOT NULL),
  conflicts AS (
    SELECT room,night FROM hotel_nights WHERE property_id=:'pilot_id'
    GROUP BY room,night HAVING count(DISTINCT booking)>1
  ),
  occupied AS (
    SELECT s."roomId" FROM room_stays s JOIN rooms r ON r.id=s."roomId"
    WHERE r."propertyId"=:'pilot_id' AND s."checkedOutAt" IS NULL
    GROUP BY s."roomId" HAVING count(*)>1
  ),
  repeated AS (
    SELECT source FROM folio_entries
    WHERE property_id=:'pilot_id' AND kind IN ('advance','import','settle')
    GROUP BY source HAVING count(*)>1
  )
SELECT json_build_object(
 'as_of_utc',now(), 'writer',(SELECT mode FROM w), 'revision',(SELECT revision FROM w),
 'rooms',(SELECT count(*) FROM openings WHERE kind='room'),
 'room_exceptions',(SELECT count(*) FROM openings WHERE kind='room' AND exception IS NOT NULL),
 'other_exceptions',(SELECT count(*) FROM openings WHERE kind<>'room' AND exception IS NOT NULL),
 'active_stays',(SELECT count(*) FROM openings WHERE kind='stay'),
 'bookings',(SELECT count(*) FROM hotel_bookings WHERE property_id=:'pilot_id'),
 'duplicate_room_nights',(SELECT count(*) FROM conflicts),
 'overlapping_open_stays',(SELECT count(*) FROM occupied),
 'repeated_credit_sources',(SELECT count(*) FROM repeated),
 'signed_dates',(SELECT count(*) FROM signed),
 'latest_close',(SELECT max(day) FROM signed),
 'last_two_consecutive',EXISTS(SELECT FROM signed WHERE day=(SELECT max(day)-1 FROM signed)),
 'changes',(SELECT n FROM changes), 'last_change',(SELECT last_seq FROM changes),
 'offline_room_allocations',(SELECT count(*) FROM reception_allocations WHERE property_id=:'pilot_id'),
 'export_denials_24h',(SELECT count(*) FROM audit_logs WHERE "propertyId"=:'pilot_id'
   AND "createdAt">=now()-interval '24 hours'
   AND action IN ('guest.export.denied','guest.release.denied','lodging.report.export.denied','pilot.export.denied'))
);
ROLLBACK;
