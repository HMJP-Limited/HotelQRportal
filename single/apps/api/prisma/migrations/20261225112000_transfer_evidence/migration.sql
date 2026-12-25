-- Keep only bank and last four digits. No raw sender identifiers or webhook payloads.
CREATE TABLE collection_sender_evidence (
  credit_id text PRIMARY KEY REFERENCES collection_credits(id) ON DELETE CASCADE,
  bank varchar(96),
  last_four varchar(4) CHECK (last_four ~ '^[0-9]{4}$')
);
CREATE INDEX collection_credit_order ON collection_credits ("propertyId","orderId") WHERE state='applied';
