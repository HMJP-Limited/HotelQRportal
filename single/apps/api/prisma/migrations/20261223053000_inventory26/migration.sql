BEGIN;
-- Existing whole-till deposits remain immutable and are checked alongside allocations.
CREATE TABLE store_allocations26 (
 property_id text NOT NULL REFERENCES properties(id),
 document text NOT NULL, reference text NOT NULL,
 shift_id text NOT NULL REFERENCES till_shifts(id),
 amount bigint NOT NULL CHECK(amount>0),
 PRIMARY KEY (property_id, reference, shift_id)
);
CREATE INDEX store_shift26 ON store_allocations26(shift_id);
CREATE TABLE store_bins26 (
 property_id text NOT NULL REFERENCES properties(id),
 document text NOT NULL, bin text NOT NULL, quantity integer CHECK(quantity>=0),
 staff text REFERENCES users(id), submitted timestamptz,
 PRIMARY KEY (document,bin)
);
CREATE TABLE store_subledger26 (
 property_id text NOT NULL REFERENCES properties(id),
 document text PRIMARY KEY, account text NOT NULL, customer text NOT NULL,
 location text NOT NULL, amount bigint NOT NULL CHECK(amount<>0),
 due date, reference text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 UNIQUE(property_id, reference)
);
CREATE INDEX store_customer26 ON store_subledger26(property_id,account,customer);
CREATE INDEX store_history26 ON store_documents(property_id,kind,source,item,state);
COMMIT;
