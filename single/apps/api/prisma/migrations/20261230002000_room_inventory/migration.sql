BEGIN;
CREATE TABLE booking_categories (
 property_id text NOT NULL REFERENCES properties(id),
 code text NOT NULL, label text NOT NULL,
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 100),
 adults integer NOT NULL CHECK(adults BETWEEN 1 AND capacity),
 children integer NOT NULL CHECK(children BETWEEN 0 AND capacity),
 beds integer NOT NULL CHECK(beds BETWEEN 0 AND capacity),
 amenities text NOT NULL, PRIMARY KEY(property_id, code),
 CHECK(adults + children >= capacity)
);
CREATE TABLE booking_inventory (
 property_id text NOT NULL, room text PRIMARY KEY REFERENCES rooms(id),
 legacy_id text NOT NULL, category text NOT NULL,
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 100),
 verified_by text REFERENCES users(id), approved_by text REFERENCES users(id),
 sale_from date, sale_until date, horizon integer NOT NULL DEFAULT 36500 CHECK(horizon BETWEEN 1 AND 36500),
 buffer_days integer NOT NULL DEFAULT 0 CHECK(buffer_days BETWEEN 0 AND 30),
 CHECK(sale_until IS NULL OR sale_from IS NULL OR sale_until>sale_from),
 retired boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
 FOREIGN KEY(property_id, category) REFERENCES booking_categories(property_id, code),
 UNIQUE(property_id, legacy_id), UNIQUE(property_id,room),
 CHECK(approved_by IS NULL OR (verified_by IS NOT NULL AND NOT retired))
);
CREATE TABLE booking_restrictions (
 property_id text NOT NULL, room text NOT NULL, id text PRIMARY KEY,
 starts date NOT NULL, ends date, reason text NOT NULL, work_version integer NOT NULL, cleared timestamptz,
 FOREIGN KEY(property_id,room) REFERENCES booking_inventory(property_id,room),
 CHECK(ends IS NULL OR ends>starts)
);
CREATE INDEX booking_restrictions_open ON booking_restrictions(room,starts) WHERE cleared IS NULL;
-- Separate sale eligibility from readiness to issue a key. Do not infer approval
-- from a QR destination, historical orders, or an existing RoomType record.
CREATE VIEW booking_room_status AS
SELECT r."propertyId" AS property_id,r.id AS room,r.number,r.floor,r.wing,r.section,
 i.sale_from,i.sale_until,i.horizon,i.buffer_days,i.legacy_id,i.category,i.capacity,i.verified_by,i.approved_by,i.retired,coalesce(i.version,0) AS version,
 coalesce(w.state,'Unassigned') AS cleaning,coalesce(w.version,0) AS work_version,(w.updated at time zone p."timeZone")::date AS inspected,
 h.data->>'condition'='Maintenance' AS maintenance,
 (now() at time zone p."timeZone")::date AS today,
 s.occupied, s.departure,
 (i.approved_by IS NOT NULL AND NOT i.retired AND t.data->>'type'=i.category
  AND t.data->>'capacity'=i.capacity::text) AS approved
FROM rooms r JOIN properties p ON p.id=r."propertyId"
LEFT JOIN booking_inventory i ON i.room=r.id AND i.property_id=r."propertyId"
LEFT JOIN hotel_room_work w ON w.room=r.id AND w.property_id=r."propertyId"
LEFT JOIN hotel_controls h ON h.property_id=r."propertyId" AND h.kind='RoomBlock' AND h.code=r.id
LEFT JOIN hotel_controls t ON t.property_id=r."propertyId" AND t.kind='RoomType' AND t.code=r.id
CROSS JOIN LATERAL (
 SELECT count(*)>0 AS occupied,
   CASE WHEN count(*)=1 THEN max(b.departure) END AS departure
 FROM room_stays a LEFT JOIN hotel_bookings b ON a.source='desk_pilot' AND b.id=a.id AND b.room=r.id
 AND b.property_id=r."propertyId" AND b.state='Confirmed' AND b.arrival<=(now() at time zone p."timeZone")::date
 WHERE a."roomId"=r.id AND a."checkedOutAt" IS NULL
) s;
COMMIT;
