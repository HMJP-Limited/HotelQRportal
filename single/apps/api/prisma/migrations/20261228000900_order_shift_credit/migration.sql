BEGIN;
SET LOCAL lock_timeout = '5s';
-- Store corrections outside the immutable order, payment and original event.
CREATE TABLE order_shift_moves (
 order_id text PRIMARY KEY REFERENCES order_attributions("orderId") ON DELETE CASCADE,
 shift_id text NOT NULL REFERENCES staff_shifts(id),
 version int NOT NULL CHECK(version>0)
);
CREATE INDEX order_shift_target ON order_shift_moves(shift_id);
-- A subsequent ordinary reassignment supersedes the explicit shift.
CREATE VIEW order_shift_credit AS
 SELECT m.order_id,m.shift_id,a."propertyId" property_id,a."staffId" staff_id,
 s."startsAt" starts,s."endsAt" ends,
 CASE WHEN o."placedAt">=s."startsAt" AND o."placedAt"<s."endsAt" THEN o."placedAt" ELSE s."startsAt" END effective
 FROM order_shift_moves m JOIN order_attributions a ON a."orderId"=m.order_id AND a.version=m.version
 JOIN orders o ON o.id=m.order_id AND o."propertyId"=a."propertyId"
 JOIN staff_shifts s ON s.id=m.shift_id AND s."propertyId"=a."propertyId" AND s."userId"=a."staffId"
 WHERE s.status<>'cancelled' AND (s."outletId" IS NULL OR s."outletId"=o."outletId")
 AND NOT EXISTS (SELECT FROM split_sales sp WHERE sp.order_id=m.order_id);

CREATE OR REPLACE FUNCTION shift_stock_apply(oid text, historical boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r record;
  adjustment int;
  bal stock_balances%ROWTYPE;
  previously int;
  applied int;
  moved boolean;
  oldline shift_stock_lines%ROWTYPE;
  count_sale boolean;
BEGIN
  -- Deferred triggers see the completed operator event, ticket routing and split.
  -- Serialise replays of the same order, including edits from different terminals.
  PERFORM 1 FROM orders WHERE id=oid FOR UPDATE;
  FOR r IN
    WITH current_lines AS (
      SELECT i.id lid, m.id item, i.quantity qty, coalesce(o."dailyNumber",o.number) ref, o."propertyId" prop, o."placedAt" stamp, credit.shift_id forced_shift,
        coalesce(ss.destination,t.destination,o."outletId") site,
        coalesce(ss.staff_id,a."staffId",e."actorId") seller, m."stockTracked" tracked
      FROM orders o JOIN order_items i ON i."orderId"=o.id
      JOIN outlet_menu_items x ON x.id=i."outletMenuItemId"
      JOIN menu_items m ON m.id=x."menuItemId" AND m."propertyId"=o."propertyId"
      LEFT JOIN menu_categories c ON c.id=m."categoryId"
      LEFT JOIN order_attributions a ON a."orderId"=o.id AND a."propertyId"=o."propertyId"
      LEFT JOIN order_shift_credit credit ON credit.order_id=o.id
      LEFT JOIN LATERAL (SELECT "actorId" FROM order_events WHERE "orderId"=o.id
        AND revision=1 AND "actorType"='staff' AND "fromStatus" IS NULL LIMIT 1) e ON true
      LEFT JOIN split_sales ss ON ss.order_id=o.id AND i.id=ANY(ss.line_ids)
      LEFT JOIN LATERAL (SELECT destination FROM prep_tickets WHERE order_id=o.id AND stage<>'cancelled'
        AND lines @> jsonb_build_array(jsonb_build_object('id',i.id)) LIMIT 1) t ON true
      WHERE o.id=oid AND NOT o."isSynthetic" AND i.status NOT IN ('voided','cancelled')
        AND o.status NOT IN ('cancelled','expired','voided')
        AND shift_drink(m,c.code)
    ), eligible AS (
      SELECT l.*, sh.id sid, coalesce(sh."startsAt"<s.first_shift,false) prior
      FROM current_lines l JOIN shift_stock_sites s ON s.outlet_id=l.site AND s.property_id=l.prop
      LEFT JOIN LATERAL (SELECT id,"startsAt" FROM staff_shifts
        WHERE "propertyId"=l.prop AND "userId"=l.seller AND status<>'cancelled'
        AND (CASE WHEN l.forced_shift IS NULL THEN "startsAt"<=l.stamp AND "endsAt">l.stamp ELSE id=l.forced_shift END)
        ORDER BY "startsAt" DESC,id LIMIT 1) sh ON true
      WHERE (l.stamp>=s.first_shift OR l.forced_shift IS NOT NULL) AND NOT l.tracked
    )
    SELECT coalesce(l.lid,prev.line_id) id,l.* FROM eligible l
    FULL JOIN (SELECT * FROM shift_stock_lines WHERE order_id=oid) prev ON prev.line_id=l.lid
    ORDER BY (l.lid IS NOT NULL),coalesce(l.item,prev.item_id),coalesce(l.lid,prev.line_id)
  LOOP
    SELECT * INTO oldline FROM shift_stock_lines WHERE line_id=r.id;
    moved := oldline.line_id IS NOT NULL AND (oldline.outlet_id,oldline.item_id) IS DISTINCT FROM (r.site,r.item);
    IF moved THEN
      IF oldline.deducted>0 THEN
        UPDATE stock_balances SET "onHand"="onHand"+oldline.deducted, revision=revision+1,"updatedAt"=clock_timestamp()
        WHERE "locationKey"=oldline.outlet_id AND "menuItemId"=oldline.item_id RETURNING * INTO STRICT bal;
        INSERT INTO stock_movements(id,"propertyId","balanceId",kind,quantity,reason,"actorId","eventKey")
        VALUES(gen_random_uuid(),bal."propertyId",bal.id,'adjustment',oldline.deducted,
          concat('Reverse order ',oid,' shift ',oldline.shift_id),oldline.staff_id,'duty:shift/'||r.id||'/'||gen_random_uuid());
      END IF;
      DELETE FROM shift_stock_lines WHERE line_id=r.id;
    END IF;
    IF r.lid IS NULL THEN CONTINUE; END IF;
    previously := CASE WHEN moved THEN 0 ELSE coalesce(oldline.deducted,0) END;
    count_sale := NOT r.prior;
    IF NOT moved AND (oldline.requested,oldline.staff_id,oldline.shift_id,oldline.covered)
      IS NOT DISTINCT FROM (r.qty,r.seller,r.sid,r.prior) THEN CONTINUE; END IF;
    -- A prior shortage must never generate a fictitious return on void.
    applied := CASE WHEN NOT count_sale THEN 0
      WHEN NOT moved AND NOT oldline.covered THEN least(previously,r.qty)+greatest(0,r.qty-oldline.requested)
      ELSE r.qty END;
    adjustment := applied-previously;
    SELECT * INTO bal FROM stock_balances WHERE "propertyId"=r.prop
      AND "locationKey"=r.site AND "menuItemId"=r.item FOR UPDATE;
    IF NOT historical AND (adjustment>0 OR (r.prior AND r.qty>coalesce(oldline.requested,0))) AND
      (bal.id IS NULL OR bal."onHand"-bal.reserved < greatest(adjustment,r.qty-coalesce(oldline.requested,0))
       OR NOT EXISTS (SELECT FROM store_supply28(r.prop,r.site) f WHERE f.component=r.item AND f.location=r.site AND f.free>=greatest(1,adjustment)))
    THEN RAISE EXCEPTION 'SHIFT_OUT_OF_STOCK'; END IF;
    IF historical THEN
      applied := least(applied,previously+greatest(0,bal."onHand"-bal.reserved));
      adjustment := applied-previously;
    END IF;
    IF adjustment<>0 THEN
      UPDATE stock_balances SET "onHand"="onHand"-adjustment,revision=revision+1,"updatedAt"=clock_timestamp()
      WHERE id=bal.id AND "onHand"-reserved>=adjustment;
      IF NOT FOUND THEN RAISE EXCEPTION 'SHIFT_OUT_OF_STOCK'; END IF;
      INSERT INTO stock_movements(id,"propertyId","balanceId",kind,quantity,reason,"actorId","eventKey")
      VALUES(gen_random_uuid(),r.prop,bal.id,'adjustment',-adjustment,
        concat('Order ',r.ref,' · shift ',coalesce(r.sid,'unassigned')),r.seller,'duty:shift/'||r.id||'/'||gen_random_uuid());
    END IF;
    INSERT INTO shift_stock_lines(line_id,order_id,outlet_id,item_id,staff_id,shift_id,requested,deducted,covered)
    VALUES(r.id,oid,r.site,r.item,r.seller,r.sid,r.qty,applied,r.prior)
    ON CONFLICT(line_id) DO UPDATE SET staff_id=excluded.staff_id,shift_id=excluded.shift_id,
      requested=excluded.requested,deducted=excluded.deducted,covered=excluded.covered,updated_at=now();
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION shift_stock_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE oid text;
BEGIN
  IF NOT EXISTS(SELECT FROM shift_stock_sites) THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='orders' THEN oid:=coalesce(NEW.id,OLD.id);
  ELSIF TG_TABLE_NAME IN ('split_sales','prep_tickets') THEN oid:=coalesce(NEW.order_id,OLD.order_id);
  ELSE oid:=coalesce(NEW."orderId",OLD."orderId"); END IF;
  IF EXISTS(SELECT FROM orders o JOIN shift_stock_sites s ON s.property_id=o."propertyId"
            WHERE o.id=oid AND o."placedAt">=s.first_shift AND NOT o."isSynthetic")
    OR EXISTS(SELECT FROM order_shift_moves WHERE order_id=oid)
    OR EXISTS(SELECT FROM shift_stock_lines WHERE order_id=oid) THEN
    PERFORM shift_stock_apply(oid);
  END IF;
  RETURN NULL;
END $$;

COMMIT;
