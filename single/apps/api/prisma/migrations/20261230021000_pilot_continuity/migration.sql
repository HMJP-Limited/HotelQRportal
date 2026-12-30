BEGIN;
-- Existing IDs remain authoritative. No names, digests, scans or raw payment references.
CREATE VIEW pilot_opening AS
WITH bill AS (
 SELECT i.property_id,i.id,i.data->>'booking' booking,
 round((i.data->>'total')::numeric*100)-coalesce((SELECT sum(round((t.data->>'total')::numeric*100))
 FROM hotel_controls t WHERE t.property_id=i.property_id AND t.kind IN ('ApplyBill','CreditBill') AND t.data->>'invoice'=i.code),0) due
 FROM hotel_controls i WHERE i.kind='TradeBill' AND i.data->>'side'='Receivable'
), source(property_id,kind,source_id,parent_id,state,kobo,exception) AS (
 SELECT r."propertyId",'room',r.id,i.legacy_id,coalesce(w.state,'Unassigned'),0::numeric,
 CASE WHEN i.legacy_id IS NULL THEN 'No inventory mapping' WHEN i.approved_by IS NULL THEN 'Inventory not approved' END
 FROM rooms r LEFT JOIN booking_inventory i ON i.room=r.id AND i.property_id=r."propertyId"
 LEFT JOIN hotel_room_work w ON w.room=r.id AND w.property_id=r."propertyId"
 UNION ALL SELECT property_id,'booking',id,room,state,0,NULL FROM hotel_bookings
 WHERE state IN ('Enquiry','Held','Confirmed') OR deposit<>0
 UNION ALL SELECT b.property_id,'advance',b.id,b.id,b.state,b.deposit,
 CASE WHEN b.deposit<>coalesce((SELECT sum(e.amount) FROM folio_entries e WHERE e.property_id=b.property_id AND e.booking=b.id AND e.kind IN ('advance','import','refund')),0) THEN 'Advance mismatch' END
 FROM hotel_bookings b WHERE b.deposit<>0 OR EXISTS(SELECT FROM folio_entries e WHERE e.property_id=b.property_id AND e.booking=b.id AND e.kind IN ('advance','import','refund') GROUP BY e.booking HAVING sum(e.amount)<>0)
 AND NOT EXISTS(SELECT FROM checkout_events x WHERE x.property_id=b.property_id AND x.booking=b.id)
 UNION ALL SELECT r."propertyId",'stay',s.id,coalesce(s."folioGroupId",s.id),s.source,0,
 nullif(concat_ws('; ',CASE WHEN h.id IS NULL THEN 'Missing stay header' END,
 CASE WHEN coalesce(b.departure::timestamp,w.expected_at AT TIME ZONE 'Africa/Lagos') IS NULL THEN 'Unknown departure' END,
 CASE WHEN NOT EXISTS(SELECT FROM guest_register g WHERE g.property_id=r."propertyId" AND g.booking=h.booking AND g.role='Lead' AND g.arrived IS NOT NULL AND g.departed IS NULL AND cardinality(g.candidates)=0) THEN 'Verify identity' END),'')
 FROM room_stays s JOIN rooms r ON r.id=s."roomId"
 LEFT JOIN stay_headers h ON h.property_id=r."propertyId" AND h.id=coalesce(s."folioGroupId",s.id)
 LEFT JOIN hotel_bookings b ON b.property_id=h.property_id AND b.id=h.booking
 LEFT JOIN booking_stay_windows w ON w.stay=s.id WHERE s."checkedOutAt" IS NULL
 UNION ALL SELECT property_id,'debtor',id,booking,'open',due,CASE WHEN due<0 THEN 'Over-applied invoice' END FROM bill WHERE due<>0
 UNION ALL SELECT property_id,'credit',id,booking,state,amount,NULL FROM reception_credit WHERE state IN ('reserved','approved')
 UNION ALL SELECT property_id,'ledger',id::text,booking,kind,amount,NULL FROM folio_entries
 UNION ALL SELECT property_id,'posting',seq::text,NULL,'posted',amount,CASE WHEN amount IS NULL THEN 'Missing posting amount' END
 FROM store_postings WHERE event ~ '^(reservation|departure|folio|company)/'
 UNION ALL SELECT o."propertyId",'outlet',t.id,o."roomStayId",t.status,t."amountMinor",
 CASE WHEN t.status<>'posted' THEN 'Unresolved posting' END FROM pms_postings t JOIN orders o ON o.id=t."orderId" WHERE t.status NOT IN ('reversed','cancelled')
 UNION ALL SELECT q.property_id,'claim',q.id,q.booking,q.method,round((a.request->>'total')::numeric*100),'Unverified funds'
 FROM folio_pending q JOIN folio_actions a USING(property_id,booking,id)
 UNION ALL SELECT property_id,'legacy folio',stay,stay,revision::text,
 coalesce((charges->>'accommodation')::numeric,0)+coalesce((charges->>'other')::numeric,0)-coalesce((charges->>'paid')::numeric,0),NULL FROM store_folios25
 UNION ALL SELECT property_id,'registration',id,booking,role,0,CASE WHEN cardinality(candidates)>0 THEN 'Verify identity' END FROM guest_register
 UNION ALL SELECT g.property_id,'approved form',jsonb_build_array(g.id,f.version)::text,g.id,'approved',0,NULL
 FROM guest_register g JOIN guest_papers f ON f.property_id=g.property_id AND g.id=f.entry
 WHERE f.accepted IS TRUE AND f.reviewed IS NOT NULL AND f.reviewer IS NOT NULL AND f.sealed<>''
 UNION ALL SELECT property_id,'stay document',id,stay,kind,0,NULL FROM stay_documents
 UNION ALL SELECT property_id,'checkout document',jsonb_build_array(booking,kind,serial)::text,booking,kind,0,NULL FROM checkout_documents
)
SELECT s.*,jsonb_build_array(s.property_id,s.kind,s.source_id)::text AS stable_id,
 CASE s.kind
 WHEN 'booking' THEN (SELECT jsonb_build_object('arrival',b.arrival,'departure',b.departure,'revision',b.revision,'nightly',b.nightly) FROM hotel_bookings b WHERE b.id=s.source_id AND b.property_id=s.property_id)
 WHEN 'stay' THEN (SELECT jsonb_build_object('room',a."roomId",'booking',h.booking,'departure',b.departure,'expectedAt',w.expected_at AT TIME ZONE 'UTC','paid',root."stayCharges"->'paid','accommodation',root."stayCharges"->'accommodation','other',root."stayCharges"->'other')
 FROM room_stays a JOIN room_stays root ON root.id=s.parent_id LEFT JOIN stay_headers h ON h.id=root.id AND h.property_id=s.property_id
 LEFT JOIN hotel_bookings b ON b.property_id=h.property_id AND b.id=h.booking LEFT JOIN booking_stay_windows w ON w.stay=a.id WHERE a.id=s.source_id)
 WHEN 'registration' THEN (SELECT jsonb_build_object('version',g.version,'room',g.room) FROM guest_register g WHERE g.property_id=s.property_id AND g.id=s.source_id)
 WHEN 'room' THEN (SELECT jsonb_build_object('version',i.version,'category',i.category,'approved',i.approved,'maintenance',i.maintenance,'workVersion',i.work_version) FROM booking_room_status i WHERE i.property_id=s.property_id AND i.room=s.source_id)
 END AS links
FROM source s;

CREATE TABLE pilot_writers (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 mode text NOT NULL DEFAULT 'existing' CHECK(mode IN ('existing','paused','reception','fallback')),
 revision int NOT NULL DEFAULT 0, exported int NOT NULL DEFAULT 0
);
CREATE FUNCTION start_pilot_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO pilot_writers(property_id) VALUES(NEW.id); RETURN NEW; END $$;
CREATE TRIGGER pilot_property AFTER INSERT ON properties FOR EACH ROW EXECUTE FUNCTION start_pilot_writer();
INSERT INTO pilot_writers(property_id) SELECT id FROM properties;
CREATE TABLE pilot_changes (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, property_id text NOT NULL, revision integer NOT NULL,
 changed timestamptz NOT NULL DEFAULT clock_timestamp(), entity text NOT NULL, operation text NOT NULL,
 prior jsonb, subsequent jsonb
);
CREATE INDEX pilot_property_sequence ON pilot_changes(property_id,seq);
CREATE TRIGGER pilot_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON pilot_changes
 FOR EACH STATEMENT EXECUTE FUNCTION immutable_folio();
CREATE TABLE pilot_baseline (
 property_id text NOT NULL, revision integer NOT NULL, stable_id text NOT NULL, item jsonb NOT NULL,
 PRIMARY KEY(property_id,revision,stable_id)
);
CREATE FUNCTION pilot_backfill(p text, v int) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE count_new bigint;
BEGIN
 INSERT INTO pilot_baseline SELECT p,v,s.stable_id,to_jsonb(s) FROM pilot_opening s WHERE s.property_id=p ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS count_new=ROW_COUNT;
 RETURN count_new;
END $$;
CREATE TRIGGER pilot_snapshot_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON pilot_baseline
 FOR EACH STATEMENT EXECUTE FUNCTION immutable_folio();
CREATE FUNCTION pilot_fields(j jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT coalesce(jsonb_object_agg(key,value),'{}') FROM jsonb_each(j)
 WHERE key IN ('id','seq','serial','day','room','roomId','booking','stay','segment','folioGroupId','version','revision','entry','source_id',
 'category','capacity','legacy_id','retired','starts','ends','cleared','sale_from','sale_until','checkedInAt','checkedOutAt','expected_at','night','arrival','departure','state','status','deposit','nightly','amount',
 'majorTotal','paid','accommodation','other','amountMinor','currency','parent','service_day','kind','orderId','role','accepted','canCharge','arrived','departed')
$$;
CREATE FUNCTION pilot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p text; j jsonb; a jsonb; b jsonb; w pilot_writers%ROWTYPE; legacy boolean:=false;
BEGIN
 IF TG_OP<>'INSERT' THEN a:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN b:=to_jsonb(NEW); END IF;
 j:=coalesce(b,a);
 IF TG_TABLE_NAME='room_stays' THEN
  SELECT "propertyId" INTO STRICT p FROM rooms WHERE id=j->>'roomId';
  legacy:=j->>'source'<>'desk_pilot';
 ELSIF TG_TABLE_NAME='booking_stay_windows' THEN
  SELECT r."propertyId" INTO p FROM room_stays s JOIN rooms r ON r.id=s."roomId" WHERE s.id=j->>'stay';
  legacy:=true;
 ELSIF TG_TABLE_NAME='pms_postings' THEN
  SELECT "propertyId" INTO p FROM orders WHERE id=j->>'orderId';
 ELSE
  p:=j->>'property_id';
  legacy:=TG_TABLE_NAME='store_folios25';
  IF TG_TABLE_NAME='store_postings' AND j->>'event' !~ '^(reservation|departure|folio|company)/' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='hotel_controls' AND j->>'kind' NOT IN ('TradeBill','ApplyBill','CreditBill','RoomBlock','ReceptionDrawer','Night') THEN RETURN NULL; END IF;
 END IF;
 SELECT * INTO w FROM pilot_writers WHERE property_id=p FOR SHARE;
 IF NOT FOUND OR w.mode='existing' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='room_stays' AND TG_OP='UPDATE' AND (a->>'source'<>b->>'source' OR a->>'roomId'<>b->>'roomId') THEN
   RAISE EXCEPTION 'Move stays using segments';
  END IF;
 IF w.mode='paused' OR (legacy AND w.mode='reception') OR
 (w.mode='fallback' AND NOT legacy AND TG_TABLE_NAME IN ('hotel_bookings','hotel_nights','room_stays','folio_actions','folio_entries','reception_credit','checkout_events','stay_documents','checkout_documents','guest_register','guest_papers','lodging_runs')) THEN
  RAISE EXCEPTION 'Lodging writer unavailable for this property' USING ERRCODE='23514';
 END IF;
 IF TG_TABLE_NAME='guest_papers' THEN
  IF (a->>'accepted') IS DISTINCT FROM 'true' THEN a:=NULL; END IF;
  IF (b->>'accepted') IS DISTINCT FROM 'true' THEN b:=NULL; END IF;
  IF a IS NULL AND b IS NULL THEN RETURN NULL; END IF;
 END IF;
 IF TG_TABLE_NAME='hotel_controls' THEN
  a:=a||jsonb_build_object('majorTotal',a#>>'{data,total}','state',a#>>'{data,state}');
  b:=b||jsonb_build_object('majorTotal',b#>>'{data,total}','state',b#>>'{data,state}');
 ELSIF TG_TABLE_NAME='store_folios25' THEN
  a:=a||jsonb_build_object('paid',a#>>'{charges,paid}','accommodation',a#>>'{charges,accommodation}','other',a#>>'{charges,other}');
  b:=b||jsonb_build_object('paid',b#>>'{charges,paid}','accommodation',b#>>'{charges,accommodation}','other',b#>>'{charges,other}');
 ELSIF TG_TABLE_NAME='room_stays' THEN
  a:=a||jsonb_build_object('paid',a#>>'{stayCharges,paid}','accommodation',a#>>'{stayCharges,accommodation}','other',a#>>'{stayCharges,other}');
  b:=b||jsonb_build_object('paid',b#>>'{stayCharges,paid}','accommodation',b#>>'{stayCharges,accommodation}','other',b#>>'{stayCharges,other}');
 END IF;
 INSERT INTO pilot_changes(property_id,revision,entity,operation,prior,subsequent)
 VALUES(p,w.revision,TG_TABLE_NAME,TG_OP,pilot_fields(a),pilot_fields(b));
 RETURN NULL;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['room_stays','booking_stay_windows','store_folios25','hotel_bookings','hotel_nights','hotel_room_work','booking_inventory',
 'booking_restrictions','guest_register','guest_papers','reception_credit','folio_entries','folio_actions','checkout_events',
 'stay_documents','checkout_documents','store_postings','pms_postings','hotel_controls','lodging_runs','reception_fiscal'] LOOP
 EXECUTE format('CREATE TRIGGER pilot_guard AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION pilot_guard()',t);
 END LOOP;
END $$;
COMMIT;
