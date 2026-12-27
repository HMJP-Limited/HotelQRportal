CREATE TABLE collection_reserve (
 property_id text NOT NULL REFERENCES properties(id), customer text NOT NULL, actor text NOT NULL,
 state text NOT NULL DEFAULT 'queued', updated timestamp NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,customer), CHECK(state IN ('queued','working','done','review'))
);
CREATE TABLE collection_health (
 property_id text PRIMARY KEY REFERENCES properties(id), last_verified timestamp, failed boolean NOT NULL DEFAULT false
);
