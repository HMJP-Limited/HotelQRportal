CREATE TABLE sales_retirement_settings (
 property_id text PRIMARY KEY REFERENCES properties(id),
 start_local text, review_days integer NOT NULL DEFAULT 365 CHECK (review_days >= 1),
 allow_admin_read boolean NOT NULL DEFAULT false, version integer NOT NULL
);
CREATE TABLE sales_retirement_batches (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id),
 label text NOT NULL, reason text NOT NULL, actor text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), criteria jsonb NOT NULL,
 count integer NOT NULL, total bigint NOT NULL, digest text NOT NULL,
 UNIQUE(property_id,id)
);
ALTER TABLE orders ADD COLUMN "retiredBatchId" text,
 ADD CONSTRAINT sales_batch_property FOREIGN KEY ("propertyId","retiredBatchId")
 REFERENCES sales_retirement_batches(property_id,id);
CREATE INDEX order_retirement ON orders ("propertyId","retiredBatchId") WHERE "retiredBatchId" IS NOT NULL;
CREATE TABLE sales_retirement_snapshots (
 batch_id text NOT NULL REFERENCES sales_retirement_batches(id),
 order_id text NOT NULL, snapshot jsonb NOT NULL, digest text NOT NULL,
 PRIMARY KEY(batch_id,order_id)
);
CREATE VIEW active_orders AS SELECT * FROM orders WHERE "retiredBatchId" IS NULL
 OR current_setting('hotelqr.include_archived',true)='on';
CREATE VIEW active_owner_orders AS SELECT r.* FROM owner_orders r WHERE
 r.order_id IS NULL OR EXISTS (SELECT FROM active_orders o WHERE o.id=r.order_id);
CREATE FUNCTION protect_retired_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."retiredBatchId" IS NOT NULL AND (TG_OP='DELETE' OR NEW."retiredBatchId" IS NOT NULL OR
 (to_jsonb(NEW)-'retiredBatchId') IS DISTINCT FROM (to_jsonb(OLD)-'retiredBatchId')) THEN
 RAISE EXCEPTION 'Restore the archived sale before changing it';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_retired_sale BEFORE UPDATE OR DELETE ON orders
 FOR EACH ROW EXECUTE FUNCTION protect_retired_sale();
