CREATE TABLE executive_monthly_caps (
 property_id text NOT NULL REFERENCES properties(id),
 beneficiary text NOT NULL REFERENCES users(id),
 cap_minor integer NOT NULL CHECK(cap_minor>=0),
 PRIMARY KEY(property_id,beneficiary)
);
CREATE INDEX executive_monthly_usage ON owner_orders(property_id,beneficiary,created);
