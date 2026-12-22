BEGIN;
CREATE TABLE store_locations(
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id), name text NOT NULL,
 kind text NOT NULL, UNIQUE(property_id,name)
);
CREATE TABLE store_rules(
 property_id text NOT NULL REFERENCES properties(id), item text NOT NULL REFERENCES menu_items(id),
 location text NOT NULL, minimum int NOT NULL, target int NOT NULL, pack int NOT NULL,
 category text NOT NULL, days int NOT NULL, supplier text REFERENCES suppliers(id),
 PRIMARY KEY(property_id,item,location)
);
CREATE TABLE store_documents(
 id text PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 property_id text NOT NULL REFERENCES properties(id), kind text NOT NULL, state text NOT NULL,
 item text REFERENCES menu_items(id), source text, destination text, author text NOT NULL REFERENCES users(id),
 data jsonb NOT NULL, revision int NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
 updated timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_docs_by_property ON store_documents(property_id,state,updated DESC);
CREATE UNIQUE INDEX store_supplier_invoice ON store_documents(property_id,(data->>'supplier'),upper(data->>'invoice'))
 WHERE kind='Purchase' AND data->>'invoice' IS NOT NULL;
CREATE TABLE store_actions(
 property_id text NOT NULL REFERENCES properties(id), request text NOT NULL, document text NOT NULL REFERENCES store_documents(id),
 actor text NOT NULL REFERENCES users(id), payload jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,request)
);
CREATE INDEX store_actions_log ON store_actions(document,created);
CREATE TABLE store_costs(
 movement text PRIMARY KEY REFERENCES stock_movements(id) ON DELETE CASCADE,
 price integer, closing integer NOT NULL, recorded timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION store_record_cost() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO store_costs(movement,price,closing)
 SELECT NEW.id, i."costPriceMinor", b."onHand" FROM stock_balances b
 JOIN menu_items i ON i.id=b."menuItemId" WHERE b.id=NEW."balanceId";
 RETURN NEW;
END $$;
CREATE TRIGGER store_cost_snapshot AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION store_record_cost();
COMMIT;
