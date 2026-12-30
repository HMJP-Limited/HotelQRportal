BEGIN;
CREATE TABLE residence_changes (
 property_id text NOT NULL, id text NOT NULL, booking text NOT NULL, actor text NOT NULL,
 payload jsonb NOT NULL, preview jsonb NOT NULL, state text NOT NULL CHECK(state IN ('Pending','Applied','Rejected')),
 reviewer text, created timestamptz DEFAULT now(), decided timestamptz,
 PRIMARY KEY(property_id,id), FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id),
 CHECK(reviewer IS NULL OR reviewer<>actor)
);
CREATE INDEX residence_history ON residence_changes(property_id,booking,created);
-- The latest segment represents the booking even after departure or a return to a prior room.
CREATE VIEW desk_current_segments AS
 SELECT DISTINCT ON (coalesce("folioGroupId",id)) coalesce("folioGroupId",id) id,
 id segment,"roomId","checkedOutAt" FROM room_stays WHERE source='desk_pilot'
 ORDER BY coalesce("folioGroupId",id),"checkedOutAt" DESC NULLS FIRST,"checkedInAt" DESC,id;
CREATE OR REPLACE VIEW booking_room_status AS
SELECT r."propertyId" AS property_id,r.id AS room,r.number,r.floor,r.wing,r.section,
 i.sale_from,i.sale_until,i.horizon,i.buffer_days,i.legacy_id,i.category,i.capacity,i.verified_by,i.approved_by,i.retired,coalesce(i.version,0) AS version,
 coalesce(w.state,'Unassigned') AS cleaning,coalesce(w.version,0) AS work_version,(w.updated at time zone p."timeZone")::date AS inspected,
 h.data->>'condition'='Maintenance' AS maintenance,
 (now() at time zone p."timeZone")::date AS today,
 s.occupied, s.departure,
 (i.approved_by IS NOT NULL AND NOT i.retired AND t.data->>'type'=i.category
  AND t.data->>'capacity'=i.capacity::text) AS approved, i.arrival_time,i.departure_time,i.turnover_minutes,
 coalesce(s.expected_at,CASE WHEN i.departure_time>time '00:00'
   THEN (s.departure+i.departure_time) AT TIME ZONE p."timeZone" END) AS expected_at
FROM rooms r JOIN properties p ON p.id=r."propertyId"
LEFT JOIN booking_inventory i ON i.room=r.id AND i.property_id=r."propertyId"
LEFT JOIN hotel_room_work w ON w.room=r.id AND w.property_id=r."propertyId"
LEFT JOIN hotel_controls h ON h.property_id=r."propertyId" AND h.kind='RoomBlock' AND h.code=r.id
LEFT JOIN hotel_controls t ON t.property_id=r."propertyId" AND t.kind='RoomType' AND t.code=r.id
CROSS JOIN LATERAL (
 SELECT count(*)>0 AS occupied,
   CASE WHEN count(*)=1 THEN max(coalesce(b.departure,(w.expected_at AT TIME ZONE p."timeZone")::date)) END AS departure,
   CASE WHEN count(*)=1 THEN max(w.expected_at) END AS expected_at
 FROM room_stays a LEFT JOIN booking_stay_windows w ON w.stay=a.id AND a.source<>'desk_pilot' LEFT JOIN hotel_bookings b ON a.source='desk_pilot' AND b.id=coalesce(a."folioGroupId",a.id) AND b.room=r.id
 AND b.property_id=r."propertyId" AND b.state='Confirmed' AND b.arrival<=(now() at time zone p."timeZone")::date
 WHERE a."roomId"=r.id AND a."checkedOutAt" IS NULL
) s;

-- Calendar claims and exact stays use half-open intervals in the hotel's zone.
-- Only the locked write path may exclude the record it is replacing.
CREATE OR REPLACE FUNCTION booking_available(
 hotel text, target text, first_day date, last_day date,
 begins timestamptz, finishes timestamptz, own_booking text, own_stay text, operation text
) RETURNS TABLE(id text, number text, version integer) LANGUAGE sql STABLE AS $$
 WITH candidate AS (
  SELECT v.*,p."timeZone" AS zone,
    coalesce(v.arrival_time,time '00:00') AS checkin,
    coalesce(v.departure_time,time '00:00') AS checkout,
    make_interval(days=>coalesce(v.buffer_days,0),mins=>coalesce(v.turnover_minutes,0)) AS gap
  FROM booking_room_status v JOIN properties p ON p.id=v.property_id
  WHERE v.property_id=hotel AND (target IS NULL OR v.room=target)
   AND v.maintenance IS NOT TRUE
   AND (v.approved OR (operation IN ('admit','extend') AND v.legacy_id IS NULL))
   AND (operation NOT IN ('admit','arrival') OR v.legacy_id IS NULL OR v.cleaning='Released')
 ), slot AS (
  SELECT c.*,
    CASE WHEN operation='arrival' THEN least(statement_timestamp(),(first_day+checkin) AT TIME ZONE zone)
         WHEN first_day IS NOT NULL THEN (first_day+checkin) AT TIME ZONE zone ELSE begins END AS lo,
    coalesce((last_day+checkout) AT TIME ZONE zone,finishes,'infinity'::timestamptz) AS hi
  FROM candidate c
 )
 SELECT s.room,s.number,s.version FROM slot s
 WHERE s.lo<s.hi AND (s.sale_from IS NULL OR s.lo>=s.sale_from::timestamp AT TIME ZONE s.zone)
  AND (s.sale_until IS NULL OR s.hi<=(s.sale_until+s.checkout) AT TIME ZONE s.zone)
  AND (s.horizon IS NULL OR (s.lo AT TIME ZONE s.zone)::date<=s.today+s.horizon)
  AND NOT EXISTS (
   SELECT FROM booking_restrictions m WHERE m.room=s.room AND m.cleared IS NULL
    AND m.starts::timestamp AT TIME ZONE s.zone<s.hi
    AND (m.ends IS NULL OR m.ends::timestamp AT TIME ZONE s.zone>s.lo OR m.ends<=s.today)
  )
  AND NOT EXISTS (
   SELECT FROM room_stays a WHERE a."roomId"=s.room AND a.id IS DISTINCT FROM own_stay
    AND ((a."checkedOutAt" IS NULL AND (
      operation IN ('admit','extend','arrival') OR s.departure IS NULL
      OR (s.expected_at IS NOT NULL AND s.expected_at<=statement_timestamp())
      OR (s.expected_at IS NULL AND (s.departure<s.today OR first_day=s.today))
      OR coalesce(s.expected_at,(s.departure+s.checkout) AT TIME ZONE s.zone)+s.gap>s.lo))
     OR (a."checkedOutAt" IS NOT NULL AND s.gap>interval '0'
         AND (a."checkedOutAt" AT TIME ZONE 'UTC')+s.gap>s.lo))
  )
  -- Keep the booking authoritative if a materialised night is missing.
  AND NOT EXISTS (
   SELECT FROM hotel_bookings b WHERE b.property_id=hotel AND b.room=s.room AND b.id IS DISTINCT FROM own_booking
    AND (b.state='Confirmed' OR (b.state='Held' AND b.expires>statement_timestamp()))
    AND (b.arrival+s.checkin) AT TIME ZONE s.zone<s.hi+s.gap
    AND ((b.departure+s.checkout) AT TIME ZONE s.zone)+s.gap>s.lo
    AND NOT EXISTS(SELECT FROM desk_current_segments a WHERE a.id=b.id AND a."roomId"=s.room AND a."checkedOutAt" IS NOT NULL)
  )
  AND NOT EXISTS (
   SELECT FROM hotel_nights n JOIN hotel_bookings b ON b.property_id=n.property_id AND b.id=n.booking
   WHERE n.room=s.room AND n.booking IS DISTINCT FROM own_booking
    AND (n.night+s.checkin) AT TIME ZONE s.zone<s.hi
    AND ((n.night+1)+s.checkout) AT TIME ZONE s.zone>s.lo
    AND (b.state<>'Held' OR b.expires IS NULL OR b.expires>statement_timestamp())
  )
 ORDER BY s.number
$$;
COMMIT;
