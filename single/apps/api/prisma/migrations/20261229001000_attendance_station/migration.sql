CREATE TABLE workforce_station(
 property_id text NOT NULL REFERENCES properties(id),
 issuer text NOT NULL,
 outlet text NOT NULL,
 digest text NOT NULL,
 expires timestamptz NOT NULL,
 PRIMARY KEY(property_id,issuer),
 UNIQUE(property_id,digest)
);
