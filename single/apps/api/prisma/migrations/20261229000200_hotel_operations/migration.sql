-- Stock eligibility is read-only. It must never activate a second inventory posting path.
CREATE VIEW operational_balances AS
SELECT b.*,i."baseNameI18n"->>'en' AS product,i.sku,
 coalesce(r.minimum,(v.settings->>'stock')::int,5) AS minimum,
 coalesce((v.settings->>'alertStock')::boolean,true) AS alerts,
 coalesce(o."nameI18n"->>'en',s.name,case when b."locationKey"='shared' then 'Shared stock' end) AS location
FROM stock_balances b JOIN menu_items i ON i.id=b."menuItemId" AND i."propertyId"=b."propertyId"
LEFT JOIN menu_categories cat ON cat.id=i."categoryId"
LEFT JOIN outlets o ON o.id=b."locationKey" AND o."propertyId"=b."propertyId" AND o.status='active'
LEFT JOIN store_locations s ON s.id=b."locationKey" AND s.property_id=b."propertyId"
LEFT JOIN outlet_stock_controls c ON c.outlet_id=o.id AND c.property_id=b."propertyId"
LEFT JOIN store_rules r ON r.property_id=b."propertyId" AND r.item=i.id AND r.location=b."locationKey"
LEFT JOIN hotel_view_options v ON v.property_id=b."propertyId"
WHERE i."isActive" AND (i."stockTracked" OR (c.enabled AND (c.menu_scope='all' OR c.menu_scope=
 CASE WHEN (CASE WHEN i."sourceData"->>'catalogue_group'='ungrouped' THEN coalesce(cat.code LIKE 'tdh-red-%',false)
 WHEN jsonb_typeof(i."sourceData"->'hotelService')='string' OR i."sourceData"->>'source_group'='personal_care' THEN false
 WHEN i."sourceData"->>'datasetId' LIKE 'ternopil-dew-red-menu-%' THEN true
 WHEN i."sourceData"->>'datasetId' LIKE 'ternopil-dew-blue-menu-%' THEN false
 WHEN i."sourceData"->>'source_group' IN ('red','blue') THEN i."sourceData"->>'source_group'='red'
 WHEN i.sku LIKE 'TDH-RED-%' THEN true WHEN i.sku LIKE 'TDH-BLUE-%' THEN false
 ELSE coalesce(cat.code LIKE 'tdh-red-%',false) END) THEN 'drinks' ELSE 'food' END)));
CREATE TABLE operations_cases (
 id text PRIMARY KEY, property text NOT NULL REFERENCES properties(id), source text NOT NULL,
 subject text NOT NULL, category text NOT NULL, author text NOT NULL REFERENCES users(id),
 assignee text NOT NULL REFERENCES users(id), backup text REFERENCES users(id), due timestamptz NOT NULL,
 amount integer, state text NOT NULL DEFAULT 'Open', revision integer NOT NULL DEFAULT 1,
 created timestamptz NOT NULL DEFAULT now(),updated timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX operations_open_source ON operations_cases(property,source) WHERE state NOT IN ('Verified','Rejected');
CREATE INDEX operations_queue ON operations_cases(property,updated DESC);
CREATE TABLE operations_history (
 issue text REFERENCES operations_cases(id), revision integer NOT NULL, actor text NOT NULL REFERENCES users(id),
 action text NOT NULL,note text NOT NULL, assigned text REFERENCES users(id), due timestamptz, at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(issue,revision)
);
CREATE TABLE operations_limits(property text REFERENCES properties(id),category text,maximum int NOT NULL,PRIMARY KEY(property,category));
