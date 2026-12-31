-- P09-01/03. Counts only. A handoff is a click, never proof of a sale.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL TIME ZONE 'UTC';
SELECT id AS pid FROM properties WHERE id=:'property_id' \gset
WITH controls AS (
 SELECT kind,data FROM hotel_controls WHERE property_id=:'pid'
), types AS (SELECT DISTINCT data->>'type' AS category FROM controls WHERE kind='RoomType'),
rates AS (SELECT data->>'type' AS category, data->'tariff' AS tariff FROM controls WHERE kind='Rate'),
handoffs AS (SELECT source,count(*) n FROM reservation_handoffs WHERE "propertyId"=:'pid' GROUP BY source)
SELECT json_build_object(
 'observed_utc',now(),
 'currency',p."baseCurrency",'timezone',p."timeZone",
 'https_host',lower(substring(p."reservationUrl" from '^https://([a-zA-Z0-9.-]+)(?:[/?#]|$)')),
 'qr_handoffs',coalesce((SELECT n FROM handoffs WHERE source='guest_qr'),0),
 'app_handoffs',coalesce((SELECT n FROM handoffs WHERE source='native_app'),0),
 'writer',(SELECT mode FROM pilot_writers WHERE property_id=p.id),
 'rooms',(SELECT count(*) FROM rooms WHERE "propertyId"=p.id),
 'room_exceptions',(SELECT count(*) FROM pilot_opening WHERE property_id=p.id AND kind='room' AND exception IS NOT NULL),
 'categories',(SELECT count(category) FROM types),
 'rates',(SELECT count(*) FROM rates),
 'matched_rates',(SELECT count(*) FROM rates JOIN types USING(category)),
 'rates_with_explicit_tax',(SELECT count(*) FROM rates WHERE tariff->>'tax' IS NOT NULL AND tariff->>'inclusive' IS NOT NULL),
 'local_bookings',(SELECT count(*) FROM hotel_bookings WHERE property_id=p.id),
 'allotments_verified',false, 'partner_verified',false, 'decision','HOLD'
) FROM properties p WHERE p.id=:'pid';
COMMIT;
